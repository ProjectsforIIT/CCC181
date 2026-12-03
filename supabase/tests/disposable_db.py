"""Operator-only connection guard for the first disposable replay."""

import contextlib
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import tempfile
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit

REF = "lrqqronkzseghtidunhc"
VERSION = "20261203150712"
FILENAME = f"{VERSION}_identity_profiles_and_system_roles.sql"


class VerificationError(Exception):
    """An error whose text is safe to print in public CI logs."""


@contextlib.contextmanager
def database():
    uri = os.environ.pop("DISPOSABLE_SUPABASE_DB_URL", "")
    pem = os.environ.pop("DISPOSABLE_SUPABASE_CA_CERT", "").strip()
    try:
        target = urlsplit(uri)
        host, port = target.hostname or "", target.port
        user = unquote(target.username or "")
        password = unquote(target.password or "")
        options = parse_qsl(target.query, strict_parsing=True)
    except ValueError:
        raise VerificationError("Invalid disposable PostgreSQL URI.") from None

    if (
        target.scheme not in {"postgres", "postgresql"}
        or not re.fullmatch(r"aws-[0-9]+-ap-southeast-1\.pooler\.supabase\.com", host)
        or port != 5432
        or user != f"postgres.{REF}"
        or target.path != "/postgres"
        or target.fragment
        or options not in ([], [("sslmode", "require")], [("sslmode", "verify-full")])
        or not password
        or any(ord(c) < 32 or ord(c) == 127 for c in password)
    ):
        raise VerificationError("Refusing a missing or non-disposable Singapore session pooler URI.")

    if not re.fullmatch(
        r"-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----",
        pem,
    ):
        raise VerificationError("The disposable CA binding must contain one PEM certificate.")

    with tempfile.NamedTemporaryFile(mode="w", encoding="ascii", suffix=".pem") as ca:
        ca.write(pem + "\n")
        ca.flush()
        trust = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        try:
            trust.load_verify_locations(cafile=ca.name)
            if ssl.PEM_cert_to_DER_cert(pem) not in trust.get_ca_certs(binary_form=True):
                raise VerificationError("The disposable certificate is not a CA certificate.")
        except (ssl.SSLError, ValueError):
            raise VerificationError("The disposable CA certificate is invalid.") from None

        env = {
            "PATH": os.environ["PATH"],
            "LC_ALL": "C",
            "PGHOST": host,
            "PGPORT": str(port),
            "PGUSER": user,
            "PGDATABASE": "postgres",
            "PGPASSWORD": password,
            "PGSSLMODE": "verify-full",
            "PGSSLROOTCERT": ca.name,
            "PGGSSENCMODE": "disable",
            "PGCONNECT_TIMEOUT": "10",
        }
        tls = urlencode({"sslmode": "verify-full", "sslrootcert": ca.name, "connect_timeout": 10})
        cli_uri = f"postgresql://{quote(user, safe='')}:{quote(password, safe='')}@{host}:{port}/postgres?{tls}"
        yield env, cli_uri


def psql(env, sql):
    try:
        result = subprocess.run(
            ["psql", "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1"],
            input=sql, text=True, env=env, capture_output=True, timeout=35,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise VerificationError("The disposable PostgreSQL client could not complete.") from None
    if result.returncode:
        raise VerificationError("Disposable PostgreSQL check failed. Raw diagnostics withheld.")
    return result.stdout


def baseline(env):
    raw = psql(env, r"""
        BEGIN READ ONLY;
        SET LOCAL statement_timeout = '10s';
        SET LOCAL search_path = pg_catalog;
        SELECT json_build_object(
            'postgres_major', current_setting('server_version_num')::int / 10000,
            'role_matches', current_user = 'postgres',
            'database_matches', current_database() = 'postgres',
            'auth_present', to_regclass('auth.users') IS NOT NULL,
            'authenticated_public_usage', has_schema_privilege('authenticated', 'public', 'USAGE'),
            'profile_present', to_regclass('public.profiles') IS NOT NULL,
            'private_schema_present', to_regnamespace('identity_private') IS NOT NULL,
            'public_tables', (SELECT count(*) FROM pg_tables WHERE schemaname = 'public')
        );
        SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS history_exists \gset
        \if :history_exists
        SELECT coalesce(json_agg(version::text ORDER BY version), '[]'::json)
        FROM supabase_migrations.schema_migrations;
        \else
        SELECT '[]';
        \endif
        ROLLBACK;
    """)
    catalog, history = map(json.loads, raw.splitlines())
    return catalog, history


def verify_installed(env):
    catalog, history = baseline(env)
    if catalog != {
        "postgres_major": 17, "role_matches": True, "database_matches": True,
        "auth_present": True, "authenticated_public_usage": True,
        "profile_present": True, "private_schema_present": True,
        "public_tables": 1,
    } or history != [VERSION]:
        raise VerificationError("Installed catalog or canonical migration version did not match.")
    controls = psql(env, """
        BEGIN READ ONLY;
        SET LOCAL search_path = pg_catalog;
        SELECT
          (SELECT count(*) = 2 FROM pg_class
           WHERE oid IN ('public.profiles'::regclass, 'identity_private.system_roles'::regclass)
           AND relrowsecurity)
          AND NOT EXISTS (
            SELECT 1 FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS api(role)
            WHERE has_schema_privilege(role, 'identity_private', 'USAGE')
               OR has_any_column_privilege(role, 'identity_private.system_roles',
                                           'SELECT, INSERT, UPDATE, REFERENCES')
               OR has_table_privilege(role, 'identity_private.system_roles',
                                      'DELETE, TRUNCATE, TRIGGER')
               OR has_any_column_privilege(role, 'public.profiles', 'INSERT, UPDATE, REFERENCES')
               OR has_table_privilege(role, 'public.profiles', 'DELETE, TRUNCATE, TRIGGER, SELECT')
               OR (role <> 'authenticated'
                   AND has_any_column_privilege(role, 'public.profiles', 'SELECT'))
          )
          AND NOT EXISTS (
            SELECT 1 FROM (VALUES ('id'), ('display_name'), ('active'), ('created_at')) AS fields(name)
            WHERE NOT has_column_privilege('authenticated', 'public.profiles', name, 'SELECT')
          );
        ROLLBACK;
    """)
    if controls.strip() != "t":
        raise VerificationError("Installed RLS or effective API privileges did not match.")
