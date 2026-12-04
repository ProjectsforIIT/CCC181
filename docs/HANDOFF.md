# JH Studios — Current Handoff

- Sprint 1 local foundation, 3 Dec 2026.
- Status — Migration 1 is accepted. Migration 2, frontend lifecycle integration, and the identity security corrections through PR #23 are on main. Corrected isolated lifecycle verification passed. Scoped dashboard evidence and hosted staging acceptance remain pending.
- Branch — `work`. Local Supabase setup is based on `573cad2`. Use `git rev-parse HEAD` after checkout to confirm the transfer commit.
- Environment — Cloud workspace source inspection. No verified staging or production URL.

## Laptop continuation

1. Bring over the reviewed `work` commit from the approved private GitHub destination or import the transfer bundle into a checkout that contains `573cad2`. Keep existing laptop edits on a separate branch before switching.
2. With Node 24 and a local Docker daemon with adequate storage, run `npm ci` from the repository root. Follow [Disposable local Supabase](SUPABASE_LOCAL.md) to start the unlinked `jh-studios-local` stack with CLI 3.5.0. Confirm that Auth, REST, and PostgreSQL point to loopback. Use only local browser-safe configuration in an ignored environment file and synthetic test data.
3. Verify database, Auth, and REST readiness, then run lint, typecheck, unit tests, and the build. The Cloud startup stopped at Docker layer registration with `no space left on device`. See the Migration 1 section below for the separate hosted disposable verification path.
4. D05, D07, D08, and the remaining D09 cutover and staging decisions are open. Sprint 2 backend work awaits real identity and RLS evidence. Agent 1 owns canonical migrations and Agent 3 retains integration and deployment coordination.

## Delivery and ownership alignment

- The delivery model is a one-time software sale. The proposed company-controlled production stack is Cloudflare Pages with managed Supabase PostgreSQL, Auth, private Storage, and approved server-side functions. D09 remains open for provider and plan approval, billing, designated operators, staging, cutover, recovery, and sale agreement terms. See the [deployment plan](DEPLOYMENT.md).
- Preserve local CLI 3.5.0 and the unlinked configuration for reproducible development. Docker storage exhaustion is a local verification blocker. Production uses managed services and does not depend on this Cloud Docker daemon. Real identity and RLS tests remain a Sprint 2 gate. D05, D07, and D08 remain open.

## Migration 1 implementation

- The [independently approved PostgreSQL preflight](https://github.com/ProjectsforIIT/CCC181/actions/runs/47133914849) ran on `main` at `0f026f7`. GitHub reported success for both `cli` and `postgres` and approval by `pplayerpurple` for `supabase-disposable`. This verifies the disposable project's pinned CLI check, PostgreSQL route, verified TLS, and fresh baseline as of that run.
- The protected apply workflow succeeded on `main` at `4db4421` against disposable project `lrqqronkzseghtidunhc`. The runner verified canonical version `20261203150712`, the installed catalog, RLS on both tables, and effective API privileges. Agent 1 retains canonical migration ownership. [Apply run 47147650141](https://github.com/ProjectsforIIT/CCC181/actions/runs/47147650141) · [Canonical SQL](../supabase/migrations/20261203150712_identity_profiles_and_system_roles.sql)
- The first live authorization run passed the anonymous profile read, insert, update, and delete denials, then failed at the public registration assertion before reaching the remaining checks. A read-only call to the same Auth API confirmed that unversioned errors return a numeric `code` and a string `error_code`, while the harness expected a string `code`. The failed run did not record its exact response status or code. The disposable Auth settings endpoint confirmed signup was disabled during diagnosis. [Authorization run 47149033336](https://github.com/ProjectsforIIT/CCC181/actions/runs/47149033336)
- A read-only Auth Admin roster check found zero accounts matching the failed run’s synthetic fixture ID. The installed restrictive foreign keys require those Auth records for their associated profiles and role grants.
- The corrected authorization run passed on `main` at `f1dbffc` against `lrqqronkzseghtidunhc`. All 69 logged assertions passed, including anonymous access denials, signup and invalid-password rejection, real-user profile visibility, cross-user isolation, private role protection, rollback-only integrity checks, existing-token denial after deactivation, and fixture cleanup. [Successful authorization run 47153319649](https://github.com/ProjectsforIIT/CCC181/actions/runs/47153319649) · [Auth compatibility PR #12](https://github.com/ProjectsforIIT/CCC181/pull/12)
- Generated the installed disposable `public` schema types using the read-only Supabase Management API. They contain `public.profiles` and exclude the private role and Auth schemas. Generated write shapes describe the schema. Effective grants and RLS govern client access. [Generated types](../src/types/database.ts)
- **Migration 1 accepted.** The corrected GitHub-hosted Docker replay on `main` at `ee8ab2b` applied the canonical SQL from an empty history. The retained catalog matched the reviewed columns, constraints, indexes, RLS policies, and effective grants. All 69 assertions matched the hosted run in order, the retained public type declaration matched the hosted types, and fixture and Docker cleanup passed. Agent 1 retains canonical migration ownership. [Successful replay](https://github.com/ProjectsforIIT/CCC181/actions/runs/47193874963) · [Verified artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47193874963/artifacts/15770025340)
- The accepted local evidence covers reproducibility under the approved hosted/local parity limits. Hosted rollout, managed TLS, and email delivery remain separate acceptance gates. [Parity limits](MIGRATION_1_RUNNER_REPLAY.md#evidence-and-parity-limits)
- The project owner disabled the original Supabase project's automatic production deploy setting after finding Migration 1 in its dashboard. GitHub records Supabase App checks targeting the original project separately from the protected disposable runs. The owner authorized metadata inspection, but the existing Data API binding returned HTTP 401 and no verified read-only catalog path was available. The original deployment is excluded from the independent replay evidence. [Incident findings and inspection plan](ORIGINAL_SUPABASE_DEPLOYMENT.md)

## Migration 2 identity lifecycle

- I4 and operator-controlled I5 were approved on 4 December 2026. Migration 2 adds invitation generations, live AAL2 Admin checks, Strategist grant and revoke, deactivation, append-only audit evidence, and serialized last-Admin protection. Agent 1 retains canonical migration ownership. The backend merged in PR #19 at `640c081`. [Approval record](IDENTITY_LIFECYCLE_DECISIONS.md) · [Implementation and frontend contract](MIGRATION_2_IDENTITY_LIFECYCLE.md)
- Eight Edge request tests and the native PostgreSQL 17 suite passed. The SQL suite uses a minimal Auth catalog fixture and verifies access control, partial provisioning, cancellation, expiry, single-use acceptance, existing-session revocation, concurrent Admin removal under read-committed and repeatable-read isolation, and operator recovery. Hosted Auth and email integration still require a separately authorized environment. The local Migration 2 type snapshot is separate from the retained hosted Migration 1 types. [Local types](../src/types/database.lifecycle.ts)
- Sprint 1 frontend review covers employee invitations and password setup, password recovery, the Admin directory, deactivation, Strategist grant and revocation, and verification using an existing TOTP factor. The dashboard uses the current employee profile and system roles. Work records still use placeholders. Admin appointment stays with the operator. Browser checks revalidate on navigation, renewed sessions, focus, and while the page is open. Supabase remains the authority for access.
- Frontend verification passed lint, typecheck, production build, all 8 unit tests, and 15 mocked Chromium integration tests. The mocks cover anonymous and non-Admin routes, profile and role changes, MFA step-up, directory pagination, invitation and account actions, and callback handling. No hosted services were used. [Browser tests](../tests/auth.spec.ts)
- The PR #20 corrections bind invitation and recovery password updates to the exact verified callback bearer. Both session-switch regressions failed on the merged baseline and pass with the correction. An Admin without a verified TOTP factor is directed to the authorized operator. Agent 1 confirmed that the operator procedure and direct Auth factor controls need separate live verification.
- PR #22 merged operator-approved factor binding. Privileged requests require a live AAL2 session with the approved factor. Recovery replaces the binding, revokes prior sessions, and retains independent approval attribution. The corrective SQL preserves Migration 1 and the initial Migration 2. [Operator factor correction](https://github.com/ProjectsforIIT/CCC181/pull/22)
- PR #23 merged selection among existing verified TOTP factors. The browser suite passed all 16 mocked tests, including selection of an approved factor later in the list. Admins without a verified factor are still directed to the authorized operator. [Factor selection](https://github.com/ProjectsforIIT/CCC181/pull/23) · [PR checks](https://github.com/ProjectsforIIT/CCC181/actions/runs/47290066192)
- PR #24 added ordered local replay, real Auth and Edge verification, and credential-free PostgreSQL CI. Its reviewed manifest matches all three canonical SQL files on main. The manual live runner still requires separate dispatch authorization. [Runner plan](MIGRATION_2_LIVE_VERIFICATION.md)
- The isolated acceptance run stopped at the pending-invitation recovery mail assertion after 94 of 95 reached assertions passed. GoTrue starts the recovery cooldown when generating the invitation magic link. The harness now checks the Auth response and retries once after the configured cooldown only for the specific email rate-limit response. PKCE redirect matching and pending-profile access checks still apply. The corrected run is recorded below. [Run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47330234527) · [Evidence artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47330234527/artifacts/15839337718)
- The corrected isolated run at `da9bb72` passed after PR #25. The job verified the three migration versions and their reviewed checksums, exercised the live security regressions, and reported temporary Supabase cleanup. Independent artifact inspection confirmed all 112 assertions passed, phase `complete`, the archive SHA-256, all three migration versions, and successful cleanup. [Corrected run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47333989601) · [Evidence artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47333989601/artifacts/15840666591) · [Evidence scope](MIGRATION_2_LIVE_VERIFICATION.md#isolated-live-evidence)
- The browser consumes invitation proofs at `/auth/invite` and PKCE recovery codes at `/auth/recovery`. Recovery links must open in the browser that requested them. When a synthetic deployment is separately authorized, match the function invite redirect and the Supabase recovery redirect allowlist to the exact approved site origin and paths. Keep hosted email delivery and hosted Auth acceptance open until verified.
- Named operator and approver, identity verification and credential custody, mail provider and sender, domains and exact redirects, AC-03 scoped dashboard evidence, and restricted staging remain open. Neither hosted database was accessed or modified. Sprint 2 work remains gated. [Operational acceptance](MIGRATION_2_IDENTITY_LIFECYCLE.md#operational-acceptance-and-validation)

## Sprint 1 recovery audit

- [Disposable Supabase setup](SUPABASE_LOCAL.md) pins CLI 3.5.0 and checks in an unlinked local configuration. Cloud startup reached the Docker image pulls. The daemon ran out of space registering the PostgreSQL layer, so database, Auth, and REST smoke tests remain pending.

- Agent 1 Data API connectivity **PASSED** with HTTP 200 and `[]` for the anonymous `limit=0` query. `public.test_table` has zero rows and RLS is enabled without `FORCE ROW LEVEL SECURITY`. Anonymous row visibility is **NOT EMPIRICALLY VERIFIED**. The `USING (true)` SELECT policy and the extra `REFERENCES`, `TRIGGER`, and `TRUNCATE` privileges for `anon` and `authenticated` require security review. Application-table RLS, authentication enforcement, and cross-user isolation remain **PENDING**. See the [verification evidence](SPRINT_1_RECOVERY.md#agent-1-data-api-verification).

- The [recovery audit](SPRINT_1_RECOVERY.md) compares the target and legacy source, records passing frontend checks, and identifies missing live identity, migrations, RLS and direct API evidence. Agent 1 is the team-confirmed sole canonical Supabase migration owner. Agent 3 retains integration and deployment coordination. Sprint 2 backend work awaits the reviewed recovery gate and D05/D07/D08.

## Sprint 2 workspace shell and prerequisite check

- At `206180a`, the repository still has no Supabase migrations. Sprint 1 live profile and role checks, RLS, and backend revocation evidence remain pending. The decision register has no approvals for D05 brand scope, D07 brief/deadline and assignment validation, or D08 reassignment. T03 and T04 are blocked.
- Added the reusable EmailWorkspace shell at /emails/:id with Brief, Deadline, and Assignments placeholders. Its presentation slots can render authorized content once available. The shell fetches no records and submits no changes.
- Lint, typecheck, build, 8 unit tests, and 3 Playwright tests against mocked Auth passed after the shell change. Playwright verifies anonymous redirection and the synthetic signed-in shell. These checks cover the existing frontend. Two-user direct API tests for scoped reads and writes, parent relationships, and assignment changes await the database foundation.
- No Sprint 2 migrations or backend interfaces are available for Sprint 3. After the foundation and scope decisions are confirmed, verify the email version and assignment interfaces under concurrency and authorization tests before using them in workflow actions.

## Sprint 1 implementation and verification

- Reviewed T01–T02, US/AC-01–03, the applicable security tests, and the architecture, database, permissions and deployment contracts. The decision register records no approvals. D09 still needs a repository placement/coexistence decision. Migration ownership is confirmed separately. Confirm the invite-only identity and permissions contract before implementing sensitive operations. Hold Sprint 2 schema work until its contracts and Sprint 1 gate are cleared.
- Rechecked the supplied `Agile.docx (1).pdf`. Pages 1–3 and 7–11 support Admin account provisioning, Admin grant/revoke of Strategist access, and valid/invalid login with a scoped dashboard. Pages 23–25 describe the original US-01/US-03 sprint and list Jude Laisac and Duke Paquit under database work. The current Sprint 1 scope includes US-02 under T02 and uses Supabase Auth and Cloudflare Pages. The source gives no decision on the new app's repository placement, Supabase migration ownership, or hosted invite/recovery setup.
- Used the repository root for reversible local evaluation, with the documented React/Vite/TypeScript layout and no legacy app or data cutover. The shell labels all module placeholders. Its Supabase client handles password sign-in, sign-out, and session changes. Anonymous visitors are sent to sign-in and the account administration route has no controls or data. Work and staff data are unavailable until the backend authorization contract is implemented.
- `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (8 cases), and `npm run build` passed. All 3 cases in `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e` passed against mocked Auth. They cover anonymous navigation, invalid and valid login, refresh, account-management unavailability, and logout. A synthetic Pages build scoped CSP to the expected origin, contained `index.html` without `404.html`, and omitted an unused environment marker from the bundle.
- Pending backend evidence includes real account provisioning and sign-in, anonymous and non-admin direct API denials, live role changes and existing-token deactivation, server-side MFA, and protected operations. Shared migrations, RLS/grants, generated types, and synthetic database fixtures await approval of the identity contract. The frontend tests do not satisfy those backend acceptance criteria.
- GitHub reports `ProjectsforIIT/CCC181` as public. Confirm the private repository destination or authorize a visibility change. Require reviewed PRs and CI for the approved private repository.
- No dedicated synthetic Supabase staging project, Cloudflare Pages project and access policy, or hosted SMTP configuration could be verified. The Cloud environment exposes no deployment secret bindings, and its connected tool catalog has no Supabase tools to verify project identity. The CLI OAuth login alone does not identify an approved staging target. Hosted invite and recovery delivery and staging smoke testing remain pending.
- Local verification used Node 24.22.3 and Chromium 156. The Supabase CLI 3.5.0 probe exited before startup because the sandbox mounts its user configuration directory read-only. The CLI 2.76.15 bootstrap also exited unsuccessfully. `npm test` in the legacy `backend/` exits 1 because its test script is a placeholder. The Sprint 1 checks run from the repository root.

## Sprint 0 record

- Reconciled the Sprint 0 drafts with the supplied Agile plan, BPMD, collaboration and use-case images, Activity, Sequence, System Architecture, Class Diagram and ERD mappings, and screen-flow SVG. [Source reconciliation](REQUIREMENTS.md#source-reconciliation)
- Verified all 20 story IDs and original Agile priorities, identified the BPMD's broader grants and brand assignments, and recorded draft scope and decision owners. [Requirements and approval checklist](REQUIREMENTS.md#decision-register)
- Recorded diagram evidence for Builder Check and client hold. Confirmation is pending for Check ownership, client revision clearance and archive authority.
- Inspected the current Express/static frontend and PostgreSQL source and documented the foundation decision. [Architecture](ARCHITECTURE.md#current-checkout-and-target)
- Recorded the target stack specified in the brief and aligned the persistent security rules, migration/type generation, and workflow replay order with it.

## Interfaces and changes

- Draft contracts specify per-email duties, scoped reads, transactional workflow actions, shared email versions, and protected history. [Database](DATABASE.md) · [Workflow](WORKFLOW.md) · [Permissions](PERMISSIONS.md)
- Sprint 0 produced Markdown changes only. Migrations, API contracts in code, and generated types remain future work.

## Validation

- ZIP integrity passed during the initial review. This review checked document links and anchors, 20 story/acceptance pairs, nine decision IDs, 13 backlog items, and 15 transitions against the proposed stage/status enums.
- Application tests, security tests, build, UAT, and deployments were outside Sprint 0's documentation scope. Runtime behavior of the existing app remains unverified.

## Blockers and risks

- D01–D09 remain open. Confirm remaining workstream ownership, repository placement and cutover, and core schema, access and workflow contracts. The decision register lists owners and affected work.

## Next steps and sprint

- Record the Sprint 1 identity decisions and migration ownership against the [approval checklist](REQUIREMENTS.md#approval-checklist). Implement and test database authorization on isolated synthetic data. Verify the private repository destination, dedicated staging access and SMTP before a hosted smoke test.
- Begin Sprint 2 core records after the Sprint 1 gate and applicable D05/D07/D08 approvals.

## Sprint history

| Sprint | Gate result | Commit/PR | Remaining blocker |
|---|---|---|---|
| 0 | Documentation complete; approvals pending | `df9feef` on `origin/work`; latest review uncommitted | Team confirmation and D01–D09 sign-off |
| 1 | Local shell builds; identity and staging gates open | `7771f55` baseline; local changes | D09 placement, identity contract, private repository and staging access |
| 2–6 | Pending | — | See backlog dependencies |
