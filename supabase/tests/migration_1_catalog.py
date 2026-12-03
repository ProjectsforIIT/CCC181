"""Expected normalized Migration 1 catalog derived from the reviewed SQL."""

import json
from pathlib import Path
import re

from disposable_db import psql

EXPECTED = {
    "rls": {"public.profiles": [True, False], "identity_private.system_roles": [True, False]},
    "columns": {
        "public.profiles.id": ["uuid", True, None],
        "public.profiles.display_name": ["text", True, None],
        "public.profiles.active": ["boolean", True, "false"],
        "public.profiles.created_at": ["timestamp with time zone", True, "now()"],
        "identity_private.system_roles.user_id": ["uuid", True, None],
        "identity_private.system_roles.role": ["text", True, None],
        "identity_private.system_roles.granted_by": ["uuid", False, None],
        "identity_private.system_roles.granted_at": ["timestamp with time zone", True, "now()"],
    },
    "constraints": {
        "public.profiles.profiles_pkey": "PRIMARY KEY (id)",
        "public.profiles.profiles_id_fkey": "FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE RESTRICT",
        "public.profiles.profiles_display_name_not_blank": "CHECK ((display_name ~ '[^[:space:]]'::text))",
        "identity_private.system_roles.system_roles_pkey": "PRIMARY KEY (user_id, role)",
        "identity_private.system_roles.system_roles_user_id_fkey":
            "FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT",
        "identity_private.system_roles.system_roles_granted_by_fkey":
            "FOREIGN KEY (granted_by) REFERENCES public.profiles(id) ON DELETE RESTRICT",
        "identity_private.system_roles.system_roles_allowed_role":
            "CHECK ((role = ANY (ARRAY['admin'::text, 'strategist'::text])))",
    },
    "indexes": {
        "public.profiles.profiles_pkey": "CREATE UNIQUE INDEX profiles_pkey ON public.profiles USING btree (id)",
        "identity_private.system_roles.system_roles_pkey":
            "CREATE UNIQUE INDEX system_roles_pkey ON identity_private.system_roles USING btree (user_id, role)",
        "identity_private.system_roles.system_roles_granted_by_idx":
            "CREATE INDEX system_roles_granted_by_idx ON identity_private.system_roles USING btree (granted_by)",
    },
    "policies": {
        "public.profiles.active_own_profile": ["PERMISSIVE", ["authenticated"], "SELECT",
                                               "((id = (SELECT auth.uid())) AND active)", None],
    },
    "grants": [f"authenticated:column:public.profiles.{field}:SELECT"
               for field in ("active", "created_at", "display_name", "id")],
}


def normalized(catalog):
    policies = {name: details.copy() for name, details in (catalog["policies"] or {}).items()}
    for details in policies.values():
        if details[3] is not None:
            # PostgreSQL may add an output alias and format a single-column subquery across lines.
            details[3] = " ".join(re.sub(r"\s+AS uid\b", "", details[3]).split())
            details[3] = re.sub(r"\(\s+", "(", details[3])
    return {**catalog, "policies": policies}


def snapshot(pg):
    sql = Path(__file__).with_suffix(".sql").read_text()
    return normalized(json.loads(psql(pg, sql)))
