# Migration 1 review packet

Base commit: `4e2beec`. Status: **Migration 1 authored, awaiting review and separate approval to apply**.

## Decision record

- Confirmed: Agent 1 alone owns canonical migrations. Isolated, synthetic-only development is authorized. The legacy Express backend and existing hosted project are outside the change scope. The one-time sale and production operational independence are established requirements.
- Established security baseline: invite-only onboarding, disabled public signup, Admin MFA for privileged operations, live account and role checks, separation of system roles from per-email duties, least privilege, and deny-by-default database access. These constraints appear in [AGENTS](../AGENTS.md) and [Permissions](PERMISSIONS.md). They apply to the design while the exact lifecycle and access contracts await approval.
- On 3 December 2026, the user approved I1–I3 within their decision-making scope, the D09 interim coexistence arrangement with unchanged legacy Express, and synthetic-only hosted disposable testing subject to Free slots. This approval authorizes preparing the named test targets. It does not close unrelated decisions. D05, D07 and D08 remain open, as do the remaining portions of D09.

### Approved scope for Migration 1

| Decision | Approved contract |
|---|---|
| I1, inactive starting state | A trusted provisioner creates the profile inactive. Verified invitation completion activates it through a later approved server path. An Auth identity without a profile has no application access. The initial state is approved. The proof of acceptance, expiry and reconciliation protocol can follow with Migration 2. |
| I2, profile and system-role contract | Use UUID-linked profiles and protected Admin/Strategist roles in a private schema, as detailed below. Retain profile and authorization attribution during deactivation. Use restrictive delete behavior. No initial Admin, production fixtures, legacy password hashes, or per-email duties in the migration. |
| I3, read and grant contract | Active authenticated users can read only their own profile projection. All client writes and all direct role reads are denied, including for an Admin. Role data stays on a non-exposed surface. |
| Interim D09 | Keep legacy Express and its database unchanged during this work. Hosted synthetic testing is authorized subject to Free capacity. Identify and verify each new project and Agent 1’s access before any database write. |

I4 and I5 remain due before Migration 2: exact invite acceptance proof and recovery, server-side AAL2 for privileged operations, allowed Strategist grant/revoke paths, immediate existing-token revocation, first and additional Admin appointment, operator recovery, and concurrent last-active-Admin protection. Production provider, pricing, contracts, staging and cutover approvals are independent of Migration 1.

## Proposed canonical change

File: [20261203150712_identity_profiles_and_system_roles.sql](../supabase/migrations/20261203150712_identity_profiles_and_system_roles.sql). The pinned CLI applies the migration as a unit and records its filename version.

| Object | Proposed contract |
|---|---|
| `public.profiles` | `id uuid` primary key referencing `auth.users(id)` with restrictive deletion. `display_name text NOT NULL` with a nonblank check using trimmed text. `active boolean NOT NULL DEFAULT false`. `created_at timestamptz NOT NULL DEFAULT now()`. Identity and activation are server-managed. |
| `identity_private.system_roles` | Dedicated non-exposed schema. `user_id uuid NOT NULL` references `public.profiles(id)`. `role` restricted to `admin` and `strategist`. Primary key `(user_id, role)`. `granted_by uuid` references `public.profiles(id)` with restrictive deletion and may be null only for a controlled out-of-band grant in the later operational contract. Add `granted_at timestamptz NOT NULL DEFAULT now()`. No implicit grant from Auth metadata. |
| Profile grant and policy | Remove inherited default grants on the new object for `PUBLIC`, `anon` and `authenticated`. Grant `authenticated` SELECT only on `id`, `display_name`, `active`, and `created_at`. The single authenticated SELECT policy requires `id = auth.uid()` and `active = true`. Enable RLS at creation. No client write policy or table write privilege. |
| Role storage and privileges | Enable RLS with no client policies. No client schema usage or role-table privileges. Review effective grants, including provider defaults and inheritance. A later trusted operation must have only the privileges it needs and verify the live caller. No callable privileged function in Migration 1. |

The proposal places role records in a private schema and uses restrictive deletion to preserve attribution. These choices implement the approved I2/I3 scope. Keep invite endpoints, mutable role operations, server-side MFA, bootstrap, and last-Admin serialization for Migration 2. Preserve the current React and legacy behavior.

## Synthetic fixtures and security test cases

Use an operator-only test harness on an explicitly approved disposable target. Create real Auth identities via the Auth Admin API and capture their generated UUIDs. Insert the matching profiles and role rows using the disposable database operator connection. Store generated test passwords and tokens in process memory or approved secret storage. Keep fixtures separate from migrations and production. Use unique synthetic addresses for each run. No mail delivery is needed for password-token fixtures.

| Fixture | Profile state | Role |
|---|---|---|
| Anonymous request | None | None |
| Auth user without profile | No row | None |
| Staff A and Staff B | Separate active records | None |
| Pending/inactive user | Inactive record | None |
| Strategist | Active record | Strategist |
| Admin | Active record | Admin |

Run direct REST checks with the project publishable key and real user tokens. Validate row sets and persisted state after denied requests. The operator connection is for fixtures and catalog assertions.

| Check | Required result |
|---|---|
| Replay and catalog on two fresh databases | Both targets apply the same reviewed migration sequence. Histories and normalized catalog assertions match. Confirm PK/FKs, enum/check constraints, inactive default, RLS flags, effective privileges and exposed schemas. Compare generated types for exposed objects. |
| Anonymous profile read and no-profile login | Anonymous profile reads return a permission denial. An authenticated user with no profile sees zero profile rows. |
| Own and cross-user reads | Staff A and B each see only their own row. Exact-ID filters for the other person return no rows in both directions. Strategist and Admin see only their own profile through direct REST. |
| Inactive with an existing token | Acquire a token while active, deactivate through the test operator, and retry with the same token. The old token sees zero profile rows. This tests the RLS predicate, while the privileged deactivation path remains a Migration 2 test. |
| Direct writes and role access | Staff, Strategist, Admin and anonymous inputs cannot insert, update, or delete protected data. Apply the same check to status and role tampering. Role storage is unavailable through the public Data API. Verify zero side effects independently. |
| Signup setting and invalid login | Direct public signup and invalid credentials are rejected. A valid synthetic password login returns a real session. Hosted Auth settings must be configured and verified independently of SQL replay. |
| Integrity | Reject orphan profile and grant rows, duplicate grants, invalid role values, blank display names, and deletion that would break attribution. |
| Deferred acceptance tests | Test actual invite/recovery delivery, server-side AAL1 denial and AAL2 success, Strategist revocation on an existing token through a role-gated operation, and concurrent last-Admin mutations with Migration 2. Application-table and cross-brand isolation remain pending. |

## Disposable hosted alternative

**Suitable for managed-database replay and real Auth/PostgREST authorization**, provided two independent fresh targets are available, their PostgreSQL major and platform settings match the intended baseline, and the runner has PostgreSQL and HTTPS access. One project can run the API matrix, but replaying against its unchanged history does not prove a second clean install. Hosted replay also leaves Docker startup, Mailpit, and local-stack parity unverified.

Supabase advertises two active Free projects, 500 MB database storage per project, and inactivity pausing. Check available slots and quotas before creating anything. Supabase will stay on Free. If slots or quotas are insufficient, use a verified disposable local stack or wait for approved Free capacity. Any separate SMTP expense requires approval. [Pricing](https://supabase.com/pricing) · [Billing FAQ](https://supabase.com/docs/guides/platform/billing-faq)

### Exact sequence after approval

1. Have the authorized project owner confirm available Free slots and approve the two new project names, access list, region, and expiry. In the Dashboard create two fresh **Free** projects, such as `jh-identity-replay-a` and `jh-identity-replay-b`, in an approved development organization. If slots are unavailable, stop and agree on an alternative. Keep existing projects untouched.
2. Record the exact new refs as the only allowed targets in a dedicated review workspace and secret scope. Cross-check each ref in Dashboard before any write. Use unique generated credentials. Keep the existing hosted ref, data, backups, credentials and production SMTP out of the workspace. Create no public demo or frontend deployment.
3. On each disposable project verify PostgreSQL major 17 against the local target, baseline schemas and migration history, and availability of needed extensions. Enable the Data API for `public` only for this test, disable automatic API table grants where supported, disable public signup and anonymous sign-ins, and use exact authorized test redirects. If settings or major differ, resolve the compatibility gap before applying the migration. Restrict database access to the approved runner where supported.
4. Verify runner HTTPS access to the new project API and its PostgreSQL connection separately. Use a direct connection where supported, or the Dashboard's session-mode pooler on port 5432 for an IPv4 runner. Use TLS and keep database credentials in the secret store. If Cloud permits HTTPS alone and blocks the database connection, use an authorized runner with both connections. [Database connections](https://supabase.com/docs/guides/database/connecting-to-postgres)
5. After disposable runtime verification, author and review the canonical migration. Then use CLI 3.5.0 from the isolated workspace. Authenticate with an authorized developer account. Keep the checkout unlinked and use the **explicit approved disposable ref** per command. Confirm the CLI's prompted target matches the allowlist. Do not use a blanket `--yes` or `SUPABASE_YES`.
   - Preflight: `jh_supabase migration list --remote="$DISPOSABLE_REF"` and `jh_supabase db push --remote="$DISPOSABLE_REF" --dry-run --skip-vault`. Expect no application history and only the reviewed identity migration in the plan.
   - Apply: `jh_supabase db push --remote="$DISPOSABLE_REF" --skip-vault`. Recheck migration history and catalog on both targets. Do not include seeds, custom roles or unrelated migrations via CLI flags. [CLI target selection](https://supabase.com/docs/guides/local-development/local-and-hosted-projects)
6. Provision only the synthetic fixtures. Run the matrix on the disposable target and record minimal sanitized evidence. Use actual password tokens with the publishable key for API tests. Built-in hosted SMTP is limited to project team addresses and currently capped at two Auth emails per project per hour. Verify invite delivery separately using an approved email sink or custom SMTP before claiming invite/recovery acceptance. [Auth flow testing](https://supabase.com/docs/guides/auth/testing-auth-flows) · [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)
7. Retain sanitized test results and revoke test credentials at expiry. The authorized owner decides when to dispose of the dedicated projects. Never reset an existing shared or hosted project to obtain a clean replay.


## Implementation and execution gates

1. The [live preflight](https://github.com/ProjectsforIIT/CCC181/actions/runs/47133914849) passed both jobs and received independent approval. It checked the unlinked disposable target `lrqqronkzseghtidunhc` using verified TLS and reported a fresh baseline.
2. Review the complete canonical migration, target guard, and [manual execution workflow](../.github/workflows/supabase-migration-1.yml). After separate approval to apply and a reviewed merge to `main`, an authorized collaborator dispatches the workflow from `main`. The designated reviewer independently approves the `supabase-disposable` deployment. The workflow uses the disposable database URI and CA secrets, rechecks the baseline before and after a dry run, and verifies the canonical version after application. A failed or timed-out run requires the recovery checks below.
3. After a successful authorized apply, run the [protected authorization workflow](../.github/workflows/supabase-migration-1-authorization.yml) for final security acceptance on the first project. Configure `DISPOSABLE_SUPABASE_PUBLISHABLE_KEY` and `DISPOSABLE_SUPABASE_SECRET_KEY` as disposable-only GitHub environment secrets alongside `DISPOSABLE_SUPABASE_DB_URL` and `DISPOSABLE_SUPABASE_CA_CERT` in `supabase-disposable`. When authorized, select **Actions → Verify Migration 1 authorization on disposable Supabase → Run workflow → main**. A designated reviewer other than the dispatcher independently approves the deployment. The test step verifies canonical history, catalog and effective RLS/grants over PostgreSQL TLS before creating any fixture. It then checks real Auth sessions and PostgREST, runs rollback-only integrity probes with expected SQLSTATEs, and attempts cleanup of every tracked fixture. The apply and authorization workflows share the same concurrency group.
4. Generate exposed TypeScript types only after verifying the applied schema. With the disposable-only read token, use CLI 3.5.0 with `gen types --lang typescript --schema public --remote=lrqqronkzseghtidunhc` and review the generated output before adding it to `src/types/database.ts`. Keep independent second-project replay pending until a separate fresh Free target is available and verified.
5. Migration 2, I4/I5, D05/D07/D08, broader D09, and Sprint 2 remain outside this change.

### Recovery after an apply failure or timeout

The apply runner sends TERM and then KILL to the CLI process group on timeout and reaps the wrapper. An interrupted client cannot determine whether PostgreSQL committed. There is no automatic retry.

1. On a trusted operator runner with the disposable database URI and CA bound securely, run the following from the reviewed checkout. The helper pins the disposable project and verifies TLS. Its history, catalog and installed-control checks use read-only transactions.

   ```bash
   cd supabase/tests
   python3 -B - <<'PY'
   from disposable_db import VERSION, VerificationError, baseline, database, verify_installed

   fresh = {
       "postgres_major": 17, "role_matches": True, "database_matches": True,
       "auth_present": True, "authenticated_public_usage": True,
       "profile_present": False, "private_schema_present": False, "public_tables": 0,
   }
   try:
       with database() as (pg, _):
           catalog, history = baseline(pg)
           if history == [VERSION]:
               verify_installed(pg)
               print("Canonical version and installed controls verified.")
           elif not history and catalog == fresh:
               print("Fresh baseline verified. Obtain separate retry authorization.")
           else:
               raise VerificationError("History or catalog diverged. Stop for Agent 1 investigation.")
   except VerificationError as exc:
       raise SystemExit(str(exc)) from None
   except Exception:
       raise SystemExit("Read-only recovery check failed. Stop for Agent 1 investigation.") from None
   PY
   ```

2. If both checks confirm successful installation, record the evidence and proceed to the separately approved authorization suite. If both confirm the unchanged baseline, record the failure and obtain separate authorization before another apply attempt. If they disagree or either is inconclusive, stop for Agent 1 investigation. Preserve the run logs and the canonical file. Any repair or history change requires separate review.

### Recovery after an interrupted authorization run

The harness logs a random 32-character hexadecimal run ID before creating accounts. If cleanup fails or the job stops, use that ID to find only the exact `<run-id>-<label>@example.test` addresses in disposable Auth. The fixture labels are `staff-a`, `staff-b`, `inactive`, `no-profile`, `strategist`, `admin`, and `signup` if signup unexpectedly succeeded. Verify the matched account IDs on the disposable project before cleanup. An authorized operator removes only those accounts' role grants and profiles, then the Auth accounts, and checks that no matching fixtures remain. Keep email addresses, passwords and tokens out of logs. Resolve interrupted cleanup before repeating the suite.
