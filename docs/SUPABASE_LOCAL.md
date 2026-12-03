# Disposable local Supabase

Use this setup for Sprint 1 identity development and synthetic integration tests. It runs alongside the existing frontend and legacy Express backend. It does not connect to their databases or change their authentication.

## Setup and targeting

Prerequisites are Node/npm, a working local Docker daemon, and approved access to the registries used by the pinned CLI and its images. The repository pins Supabase CLI **3.5.0** in the invocation below and PostgreSQL major **17** in [config.jsonc](../supabase/config.jsonc). PostgreSQL 17 is a local tooling choice. Verify the target major version before any future hosted rollout.

From the repository root in Bash:

```bash
jh_supabase() {
  env -u SUPABASE_STACK -u SUPABASE_EXPERIMENTAL_STACK \
    -u SUPABASE_INTERNAL_IMAGE_REGISTRY -u SUPABASE_INTERNAL_SLIM_REGISTRY_URL \
    -u DOCKER_CONTEXT -u DOCKER_TLS -u DOCKER_TLS_VERIFY -u DOCKER_CERT_PATH \
    SUPABASE_HOME=/tmp/jh-studios-supabase-cli \
    DOCKER_HOST=unix:///var/run/docker.sock \
    npm exec --yes --cache /tmp/jh-studios-supabase-npm \
    --package supabase@3.5.0 -- supabase --workdir "$PWD" "$@"
}
jh_supabase --version
test ! -e supabase/.temp/project-ref
```

The writable `SUPABASE_HOME` avoids the CLI's read-only home-directory error in Codex Cloud. Use the verified local Docker socket. On another workstation, use its authorized local Docker socket if the path differs. Keep the project unlinked and use a dedicated Docker environment with no public port forwarding. The local project ID is `jh-studios-local`. Requests from tests should explicitly target `http://127.0.0.1:54321` for Auth and REST and loopback port `54322` for PostgreSQL. Do not source hosted credentials into local test commands. Local SMTP captures messages instead of sending them externally.

Treat npm caches, CLI state, images, containers, and volumes as disposable across Cloud tasks. Persistence was not verified across a fresh task. The checked-in config and versioned command are the source for recreating the stack. After this configuration is reviewed and committed, a fresh checkout can start it without running init again.

## Start, check, stop, and reset

```bash
umask 077
jh_supabase start > /tmp/jh-studios-supabase-start.log 2>&1
docker ps --filter name=jh-studios-local --format '{{.Names}} {{.Status}}'
```

CLI startup and status output may contain generated local credentials. Keep it in a private file or pipe it directly into a test. Do not copy the output into logs shared with others. A smoke check should query PostgreSQL for the current database and a constant through the local container, request Auth health on loopback, and request the PostgREST root with the local publishable key read from `jh_supabase status -o json`. Check that the status API URL is loopback port 54321 before sending a request. The REST root may have no application routes yet.

## Codex Cloud verification

- CLI 3.5.0 returned its pinned version using a writable `SUPABASE_HOME`. `supabase init` produced the standard JSONC configuration. Docker daemon 29.9.2 responded on the local Unix socket. Startup targeted the unlinked `jh-studios-local` project.
- The daemon received HTTP 403 from `public.ecr.aws`. The CLI's automatic `ghcr.io` fallback downloaded Auth, PostgREST, Kong, and local mail images. PostgreSQL image `17.12.0.006` failed during layer registration in the daemon's `vfs` store with `no space left on device`. The stack did not start. PostgreSQL, Auth, and REST smoke checks are pending.
- On an authorized Docker workstation or Cloud environment with sufficient Docker storage, run the same pinned command from a fresh checkout. Allow the CLI's supported registries through the approved network policy. Verify that the database image unpacks and the services are healthy before running the smoke checks above. A live hosted database is outside this procedure.

Use `jh_supabase stop` to shut down. Use `jh_supabase db reset --no-seed` only to discard the disposable local project's data and replay its canonical migrations. In CLI 3.5.0 the reset target defaults to local. Leave `--remote` absent. Once approved SQL tests exist, run `jh_supabase test db` from this unlinked checkout. Add real Auth and REST tests using distinct synthetic identities, including pre-revocation tokens. A service health check does not verify application authorization.

## Approval boundary and proposed migrations

Agent 1 is the confirmed sole canonical migration owner. The user approved an isolated local development environment and preservation of the hosted and legacy systems for this task. The local Auth settings disable public signup and anonymous sign-ins, consistent with the documented invite-only security baseline. Local provisioning does not resolve D09 coexistence, cutover, staging, SMTP, or account mapping. The detailed invite activation, bootstrap and Admin lifecycle proposals still require review. D05, D07 and D08 remain open.

Proposed filenames use UTC timestamps assigned at authoring. No migration files are included in this setup.

| Proposed filename | Responsibility |
|---|---|
| `<UTC_TIMESTAMP>_identity_profiles_and_system_roles.sql` | Auth-linked UUID profiles, protected active status and system roles, key and integrity constraints, explicit least-privilege grants and deny-by-default RLS at creation. |
| `<UTC_TIMESTAMP>_privileged_identity_operations.sql` | Approved activation, role grant/revoke and deactivation operations, live role/status and MFA checks, atomic last-active-Admin protection, and restricted function execution. Auth Admin calls and invite reconciliation remain server-side. |

Bootstrap and synthetic fixtures are separate. After approval, replay the pinned sequence on two fresh disposable databases and compare generated types. Verify denial for anonymous, ordinary, inactive, revoked-token and AAL1 Admin requests, successful authorized AAL2 operations, and concurrent last-Admin protection before any hosted rollout.
