BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '10s';

WITH tables AS (
    SELECT n.nspname || '.' || c.relname AS name, c.oid, c.relrowsecurity, c.relforcerowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE (n.nspname, c.relname) IN (('public', 'profiles'), ('identity_private', 'system_roles'))
), cols AS (
    SELECT t.name, t.oid, a.attname, a.attnum, format_type(a.atttypid, a.atttypmod) AS type,
           a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS default_value
    FROM tables t JOIN pg_attribute a ON a.attrelid = t.oid
    LEFT JOIN pg_attrdef d ON d.adrelid = t.oid AND d.adnum = a.attnum
    WHERE a.attnum > 0 AND NOT a.attisdropped
), roles(role) AS (
    VALUES ('anon'), ('authenticated'), ('service_role')
), grants AS (
    SELECT role || ':schema:identity_private:' || privilege AS permission
    FROM roles CROSS JOIN (VALUES ('USAGE'), ('CREATE')) p(privilege)
    WHERE has_schema_privilege(role, 'identity_private', privilege)
    UNION ALL
    SELECT role || ':table:' || t.name || ':' || privilege
    FROM roles CROSS JOIN tables t
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'),
                       ('REFERENCES'), ('TRIGGER'), ('MAINTAIN')) p(privilege)
    WHERE has_table_privilege(role, t.oid, privilege)
    UNION ALL
    SELECT role || ':column:' || c.name || '.' || c.attname || ':' || privilege
    FROM roles CROSS JOIN cols c
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) p(privilege)
    WHERE has_column_privilege(role, c.oid, c.attnum, privilege)
)
SELECT json_build_object(
    'rls', (SELECT json_object_agg(name, json_build_array(relrowsecurity, relforcerowsecurity)) FROM tables),
    'columns', (SELECT json_object_agg(name || '.' || attname,
                     json_build_array(type, attnotnull, default_value)) FROM cols),
    'constraints', (SELECT json_object_agg(t.name || '.' || c.conname, pg_get_constraintdef(c.oid))
                    FROM tables t JOIN pg_constraint c ON c.conrelid = t.oid),
    'indexes', (SELECT json_object_agg(t.name || '.' || i.relname, pg_get_indexdef(i.oid))
                FROM tables t JOIN pg_index x ON x.indrelid = t.oid
                JOIN pg_class i ON i.oid = x.indexrelid),
    'policies', (SELECT json_object_agg(t.name || '.' || p.policyname,
                      json_build_array(p.permissive, p.roles, p.cmd, p.qual, p.with_check))
                 FROM tables t JOIN pg_policies p ON t.name = p.schemaname || '.' || p.tablename),
    'grants', (SELECT coalesce(json_agg(permission ORDER BY permission), '[]'::json) FROM grants)
);

ROLLBACK;
