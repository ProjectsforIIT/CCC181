# JH Studios — Current Handoff

- Sprint 1 local foundation, 3 Dec 2026.
- Status — Sprint 1 has conditional development acceptance. Migration 1 is accepted. Migration 2, frontend lifecycle integration, and the identity security corrections through PR #23 are on main. Corrected isolated lifecycle verification passed. Scoped dashboard evidence and hosted staging acceptance remain pending.
- Branch — `work`. Local Supabase setup is based on `573cad2`. Use `git rev-parse HEAD` after checkout to confirm the transfer commit.
- Environment — Cloud workspace source inspection. No verified staging or production URL.

## Laptop continuation

1. Bring over the reviewed `work` commit from the approved private GitHub destination or import the transfer bundle into a checkout that contains `573cad2`. Keep existing laptop edits on a separate branch before switching.
2. With Node 24 and a local Docker daemon with adequate storage, run `npm ci` from the repository root. Follow [Disposable local Supabase](SUPABASE_LOCAL.md) to start the unlinked `jh-studios-local` stack with CLI 3.5.0. Confirm that Auth, REST, and PostgreSQL point to loopback. Use only local browser-safe configuration in an ignored environment file and synthetic test data.
3. Verify database, Auth, and REST readiness, then run lint, typecheck, unit tests, and the build. The Cloud startup stopped at Docker layer registration with `no space left on device`. See the Migration 1 section below for the separate hosted disposable verification path.
4. The stakeholder approved conditional Sprint 1 development acceptance and D05, D07 and D08 for Sprint 2. Follow the scoped backend contract for integration. Agent 1 owns canonical migrations and Agent 3 retains integration and deployment coordination. D09 cutover and staging remain release gates.

## Delivery and ownership alignment

- The delivery model is a one-time software sale. The proposed company-controlled production stack is Cloudflare Pages with managed Supabase PostgreSQL, Auth, private Storage, and approved server-side functions. D09 remains open for provider and plan approval, billing, designated operators, staging, cutover, recovery, and sale agreement terms. See the [deployment plan](DEPLOYMENT.md).
- Preserve local CLI 3.5.0 and the unlinked configuration for reproducible development. Docker storage exhaustion is a local verification blocker. Production uses managed services and does not depend on this Cloud Docker daemon. Isolated Sprint 1 identity evidence satisfies the development prerequisite. Sprint 2 changes have their own direct API and RLS checks.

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
- Named operator and approver, identity verification and credential custody, mail provider and sender, domains and exact redirects, AC-03 scoped dashboard evidence, and restricted staging remain open. Neither hosted database was accessed or modified during isolated acceptance. The stakeholder deferred these hosted gates to release acceptance. [Operational acceptance](MIGRATION_2_IDENTITY_LIFECYCLE.md#operational-acceptance-and-validation)

## Sprint 1 recovery audit

- [Disposable Supabase setup](SUPABASE_LOCAL.md) pins CLI 3.5.0 and checks in an unlinked local configuration. Cloud startup reached the Docker image pulls. The daemon ran out of space registering the PostgreSQL layer, so database, Auth, and REST smoke tests remain pending.

- Agent 1 Data API connectivity **PASSED** with HTTP 200 and `[]` for the anonymous `limit=0` query. `public.test_table` has zero rows and RLS is enabled without `FORCE ROW LEVEL SECURITY`. Anonymous row visibility is **NOT EMPIRICALLY VERIFIED**. The `USING (true)` SELECT policy and the extra `REFERENCES`, `TRIGGER`, and `TRUNCATE` privileges for `anon` and `authenticated` require security review. Application-table RLS, authentication enforcement, and cross-user isolation remain **PENDING**. See the [verification evidence](SPRINT_1_RECOVERY.md#agent-1-data-api-verification).

- The [recovery audit](SPRINT_1_RECOVERY.md) compares the target and legacy source, records passing frontend checks, and identifies missing live identity, migrations, RLS and direct API evidence. Agent 1 is the team-confirmed sole canonical Supabase migration owner. Agent 3 retains integration and deployment coordination. This historical audit preceded the conditional development acceptance and Sprint 2 approvals.

## Sprint 2 backend and development acceptance

- **Conditional Sprint 1 development acceptance.** The independently inspected isolated replay passed 112 assertions with matching migration checksums and cleanup. The stakeholder approved Sprint 2 development and the D05/D07/D08 choices within US-04–07. Hosted staging, transactional email and operational acceptance remain separate release gates. AC-03 still needs scoped dashboard evidence with distinct users, deep links and stale sessions. [Evidence](https://github.com/ProjectsforIIT/CCC181/actions/runs/47333989601/artifacts/15840666591) · [Decision record](SPRINT_2_DECISIONS.md)
- T03 adds owned brands, flows and emails. T04 adds draft briefs, optional deadlines and current per-email duties. RLS uses live sessions, account status and ownership/assignment. The reassignment RPC locks and versions the email and retains the previous assignee and actor in private append-only history. [Frontend integration contract](SPRINT_2_BACKEND_CONTRACT.md)
- Fresh PostgreSQL 17 and PostgREST 16.6 passed six Sprint 2 subtests covering direct API denials, invalid parent references, parent-context minimization, concurrent versions and same-token revocation. The database suite uses synthetic Auth sessions and a locally signed token. The original lifecycle PostgreSQL suite, Edge tests, replay guard tests, lint, typecheck, build, eight unit tests and 16 mocked browser tests passed. GitHub CI repeats the isolated test without hosted credentials.
- The merged Sprint 2 frontend integrates the scoped dashboard, managed brand/flow/email routes, draft brief and local-time deadline editing, and version-checked duty assignments. Assigned employees use the parent-context RPC and see their own duties. Scoped reads revalidate on focus, visibility changes and a timer, and clear on session or role changes. Sprint 3 adds workflow transitions separately. Changes affecting submitted or approved work and archive/delete operations remain deferred. The accepted Sprint 1 migration files and their reviewed checksums are intact. The historical Migration 2 local replay still stages exactly those three files; later versions are outside its reviewed prefix.

### Sprint 2 frontend verification

- Lint, typecheck, production build, 8 unit tests, and 22 mocked Chromium tests passed. The 6 Sprint 2 cases cover record creation and edits, optional deadlines, staff pagination, Designer/Design Approver separation, audited-RPC inputs for reassignment, stale versions, cross-scope navigation, Admin isolation, and reassignment on an existing session. [Browser cases](../tests/auth.spec.ts)
- Independent review accepted T03/T04 for development at main `3d56a98` using isolated backend and mocked frontend evidence. Live scoped dashboard and hosted release acceptance remain separate.

## Sprint 3 workflow

- The stakeholder approved D04, D06, D07 and D08 for Sprint 3. The additive workflow migration implements versioned transitions, immutable evidence, live scope, handoffs and combined history. The managing Strategist performs Check. A distinct Builder is required pending a dual-role policy. [Frontend API contract](SPRINT_3_BACKEND_CONTRACT.md)
- The email workspace uses the reviewed contract for submissions, reviews, revisions, client outcomes, build and Check, and deployment recording. The dashboard shows the current stage, deadline and live handoff. History pages include immutable evidence and draft activity. The frontend rechecks scope after denial and reuses the exact request on an uncertain retry.
- Local lint, typecheck, production build, 8 unit tests and 28 mocked Chromium tests passed. The browser suite includes 22 Sprint 1/2 regressions and six Sprint 3 scenarios. The independent acceptance verdict follows. Scoped release verification and hosted acceptance remain separate. The handoff still requires separate policies for dual-role Check, copy self-review alternatives and disabled assignees whose duties already contributed evidence. [Browser tests](../tests/auth.spec.ts)

### Independent Sprint 3 acceptance — APPROVED for development

- Reviewed merged PRs [#30](https://github.com/ProjectsforIIT/CCC181/pull/30) and [#31](https://github.com/ProjectsforIIT/CCC181/pull/31) at main `3d56a98`. All three main CI jobs passed. Supabase Preview was skipped. [CI run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47668675579)
- The isolated PostgREST matrix and mocked browser evidence cover all nine stages, copy/client/build revision loops, managing Strategist Check, explicit deployment confirmation, scoped handoffs, live authorization and revocation, same-request replay, concurrent writes, evidence immutability and audit rollback. Focused isolated checks confirmed design revision/resubmission, stale design rejection and cross-brand handoff denial with synthetic Auth users and signed local tokens.
- **D07 resolved at `98ea070`.** Merged PR #33 adds a validation trigger for new immutable design evidence. The authenticated PostgREST regression rejects the original `:99999` URL with HTTP 400 / `22023`, confirms unchanged stage, status, version, evidence and history, and accepts a valid HTTPS design link. Earlier canonical migrations are byte-for-byte unchanged. All three checks passed on the main push. [PR #33](https://github.com/ProjectsforIIT/CCC181/pull/33) · [Final main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47669588144)
- The focused frontend check confirmed rejection of the original URL and acceptance of the valid test link. The server remains stricter for some browser-parseable URLs, including port zero. The frontend handles the server's validation error and allows correction without advancing the email.
- Dual-role Check currently requires a separate Builder. Alternative copy reviewers and replacement of disabled contributors whose duties already produced evidence await policy decisions. The existing fail-closed rules remain in effect.

## Sprint 4 backend

- D01/D02/D03 and the D09 attachment subdecision are approved. The backend adds scoped search, archive/restore, a private Storage bucket and authenticated attachment transport. Isolated PostgreSQL/PostgREST and mocked attachment request tests passed. The frontend is merged in PR #38. Independent development acceptance is recorded below. Hosted release gates remain pending. Isolated real Storage and Edge Runtime verification passed as recorded below. [Decisions](SPRINT_4_DECISIONS.md) · [Frontend contract](SPRINT_4_BACKEND_CONTRACT.md)

### Sprint 4 Storage and Edge Runtime verification

- Reviewed backend PR #36 at main `92a0ebb`. Its three main CI jobs passed. A separate, loopback-only Supabase CLI 3.5.0 stack on a standard GitHub-hosted runner replayed the canonical migrations, exercised real Auth, PostgreSQL, PostgREST, Storage and Edge Runtime, and removed the temporary stack. The run logged 44 passing assertions using synthetic users and files. [Main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47672139819) · [Live verification run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47673182533) · [Sanitized evidence](https://github.com/ProjectsforIIT/CCC181/actions/runs/47673182533/artifacts/15997193468)
- Assignee and managing Strategist uploads, byte-for-byte authenticated download, spoofed PDF, mismatched extension, oversize rejection, same-token revocation and reassignment, archive visibility and restore, retention of finalized files, and protected abandoned-object cleanup passed. Direct Storage read, signing, arbitrary upload and overwrite were denied. Direct deletion had no effect. The invalid uploads left no attachment records.
- Codex Cloud could not start the stack. Its Docker daemon received HTTP 403 from Public ECR and Docker Hub. GHCR downloads reached layer registration but exhausted Docker storage. The runner supplied the live verification without hosted credentials. Hosted release acceptance, cleanup scheduling stay open.

## Sprint 4 independent acceptance — APPROVED for development

- The dashboard now applies stage and status filters on the current scoped email query and resets its cursor on filter changes. It shows exact visible, in-progress, awaiting-review and on-hold counts using authenticated PostgREST HEAD requests with the same scope. Existing live workflow handoffs and deadlines remain visible, and scope rechecks refresh both rows and counts. Email details and paginated history use the existing Sprint 3 contract. [Dashboard](../src/features/work/Records.tsx) · [Workflow contract](SPRINT_3_BACKEND_CONTRACT.md)
- Disposable local Supabase Auth and PostgREST verification covered two Strategists, assigned staff and an unassigned employee. It confirmed anonymous count denial, cross-scope zero counts, combined filters, actionable and waiting rows, and row/count eviction after reassignment on the original staff token. Synthetic fixtures were cleaned up. The isolated PostgREST CI test repeats filtered count denial and same-token revocation. [API tests](../supabase/tests/sprint_2_backend.test.cjs)
- Lint, typecheck, production build, 8 unit tests and 34 mocked browser tests passed locally. Sprint 4 cases cover filtering, cursor reset, mobile layout, scope changes, literal search, versioned archive/restore, file validation, authenticated downloads and finalized-list checks before retrying uncertain uploads. Final main CI reproduced the 8 unit tests and 34 mocked browser cases. [Browser tests](../tests/auth.spec.ts)

Merged PRs [#36](https://github.com/ProjectsforIIT/CCC181/pull/36), [#37](https://github.com/ProjectsforIIT/CCC181/pull/37), and [#38](https://github.com/ProjectsforIIT/CCC181/pull/38) were reviewed at main `3da0442`. The latter two frontend and evidence merges preserve all backend migrations. All three final main CI jobs passed. The separate merged-head Storage run remains applicable because the main merge left the frontend, tests and migrations unchanged. Its logs confirm all 44 assertions and cleanup. The focused attachment handler probe verified the frontend's cross-origin upload/download header sets and rejection of an unapproved Origin. Browser flows use mocks, and the real Storage matrix exercises the API directly. [Main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47674403106) · [44-assertion run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47673853485)

| Story | Reviewed implementation and evidence |
|---|---|
| US-01 | Admin invitation and employee activation/login are covered by the isolated lifecycle run and browser cases. Hosted email delivery remains open. |
| US-02 | Admin grant/revoke operations persist Strategist access. The lifecycle and dashboard suites cover role loss on an existing session. |
| US-03 | Valid/invalid login and scoped dashboard are verified by identity, local Auth/PostgREST and browser evidence. Hosted scoped dashboard acceptance remains open. |
| US-04 | Managing Strategist can create/edit brands and open associated work. PostgREST verifies ownership. |
| US-05 | Flow and email management use validated parents. Cross-brand creation and invalid relationships are rejected in PostgREST. |
| US-06 | Draft brief and optional deadline persist. Scoped workspace access and version checks cover editing and visibility. |
| US-07 | Per-email duties appear on scoped work. API and browser tests cover separation, assignment changes and revocation. |
| US-08 | Copy submission, managing Strategist review and revision/resubmission use immutable evidence and valid versions. Self-review remains denied. |
| US-09 | Design submission requires approved copy. Distinct Design Approver review and revisions are covered, including valid HTTPS evidence and D07 rejection. |
| US-10 | Only named, authorized transitions advance the state. Stale, concurrent, unauthorized and failed-audit requests are exercised in isolation. |
| US-11 | Client pending/revision/approval are recorded. Revision requires a new design and fresh approvals before Build. |
| US-12 | Assigned Builder records completion. Managing Strategist Check, failed-check correction and fresh confirmation are exercised. |
| US-13 | Current stage/status, optional deadline and live next action appear in scoped dashboard and workspace. |
| US-14 | Transition commit records the next responsible user and immutable history. The next-action query honors live scope. |
| US-15 | Assigned Builder can record Pending or explicitly confirm Deployed after Check. The deployment action records an external outcome. |
| US-16 | Frontend validates selection and sends authenticated bytes through the Edge gateway. Real Storage confirms validation, byte-for-byte download, archive/restore retention, revocation, cleanup and direct bypass denial. |
| US-17 | Combined stage/status filters, scoped counts, cursor reset and same-token revocation are covered by local Auth/PostgREST and browser tests. |
| US-18 | Literal case-insensitive flow and email search is scoped and paged by UUID. Browser tests cover navigation and the API verifies cross-brand isolation. |
| US-19 | Scoped paginated history is ordered by version. Audit rollback, archive preservation and loss of access after archive are covered. |
| US-20 | Managing Strategists can open completed/archived work and restore it with version checks. Isolated API and browser evidence cover scope and retention. |

**Feature freeze approved. Sprint 5 is ready for verification and UAT.** Dual-role Check, alternative copy reviewers, and recovery for disabled contributors with existing evidence remain deferred. Keep fail-closed behavior. Hosted transactional email, staging, operational acceptance, cleanup scheduling and hosted release gates remain open.

## Sprint 5 validation

- Reviewed frozen main `aae8a39`. Its GitHub-hosted application, PostgreSQL and PostgREST CI jobs passed. The npm lockfile audit reported zero advisories. Prior 69-assertion identity, 112-assertion lifecycle, 44-assertion Storage and browser evidence remains linked in the Sprint 5 report.
- The combined disposable Chromium run passed Admin MFA, invitation and activation, existing-session role and account changes, scoped dashboards, record creation, the approved workflow, Storage transfers, search, and archive/restore. [Combined run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47677406559)
- T11 isolated validation is approved. PR #43 retains the closing evidence for review. The report distinguishes live browser, disposable API and mocked evidence and tracks remaining mandatory checks, the role-based UAT script and hosted release gates. Stakeholder UAT is pending. [Sprint 5 test report](TEST_REPORT.md) · [Integration review](https://github.com/ProjectsforIIT/CCC181/pull/40)

### Merged Sprint 5 follow-up

PRs #40 and #41 are merged. Final main `e795fb5` passed all three CI jobs, including the keyboard regression. The closure runner passed multi-duty negative access, literal text, same-tab history and reload isolation, keyboard focus and attachment persistence across frontend process replacement. Internal validation is **APPROVED** at `dbcbb34`. The focused browser check verified cross-tab sign-out, account switching and data eviction. The isolated logical recovery drill passed in 18.670 seconds through verification after a 1.822-second backup, and cleanup passed. The earlier composite failure was not reproduced in the focused run. [Final main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47680266092) · [Recovery and cross-tab run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47680646548)

Stakeholder UAT and hosted operational recovery acceptance remain pending. [Main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47678155716) · [Evidence and recovery procedure](TEST_REPORT.md#t11-follow-up-on-merged-main)

## Historical Sprint 1 implementation and verification

- Reviewed T01–T02, US/AC-01–03, the applicable security tests, and the architecture, database, permissions and deployment contracts. At the initial review, identity and coexistence approvals were pending. The acceptance and migration records above supersede that baseline.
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

- Sprint 3 is accepted for development. Sprint 4 adds isolated live scoped dashboard evidence. Hosted staging, transactional email, operational acceptance and the remaining D09 release decisions remain open. The decision register tracks separately deferred workflow scope.

## Next steps and sprint

- For the hosted release gate, verify the private repository destination, restricted staging access, operational approvals and SMTP before a hosted smoke test.
- Use the frozen Sprint 4 implementation and evidence for Sprint 5 verification and UAT.

## Sprint history

| Sprint | Gate result | Commit/PR | Remaining blocker |
|---|---|---|---|
| 0 | Documentation complete | `df9feef` baseline | See open items in the decision register |
| 1 | Conditionally accepted for development | [Isolated acceptance evidence](https://github.com/ProjectsforIIT/CCC181/actions/runs/47333989601/artifacts/15840666591) | Scoped dashboard evidence and hosted release acceptance |
| 2 | T03/T04 backend and frontend implemented, with isolated backend and mocked frontend checks passed | [Backend PR #28](https://github.com/ProjectsforIIT/CCC181/pull/28) | Live scoped dashboard and hosted release evidence |
| 3 | APPROVED for development | [Final main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47669588144) | Deferred policy decisions and hosted release acceptance |
| 4 | APPROVED for development and feature freeze | [Sprint 4 acceptance](#sprint-4-independent-acceptance--approved-for-development) | Deferred policies, cleanup scheduling and hosted release gates |
| 5–6 | Pending | — | See backlog dependencies |

### Sprint 6 deployment and pre-UAT readiness

- Protected staging releases passed at `a327684` and `4b3453c`. The designated project reached eleven migrations and the last release deployed `identity-lifecycle` after verification. Main CI passed all three jobs at `4b3453c`. The latest encrypted pre-apply database artifact contains ten migration versions. [Latest staging run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47804167669) · [Main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47803189539) · [Backup](https://github.com/ProjectsforIIT/CCC181/actions/runs/47804167669/artifacts/16053350544)
- The operator reported working Cloudflare Access on the placeholder and receipt of a Gmail SMTP recovery email. An approved application deployment ID/SHA, authenticated hosted UI review, full recovery and Gmail Edge invitation delivery still need evidence. The Cloud network blocked the Pages review request before reaching the site. Klaviyo remains on stakeholder hold. [Release evidence](DEPLOYMENT.md#current-sprint-6-evidence)
- Demonstration readiness is pending the protected application and approved synthetic rehearsal. Stakeholder UAT, hosted-source restoration, scheduled cleanup and production approval remain pending. No staging data or configuration changed during preparation. [Role checklist, fixture plan and recovery procedure](PRE_UAT_REHEARSAL.md) · [Employee and Admin guide](USER_GUIDE.md)

- Main `4ae89de` passed all three CI jobs. Current Pages and Supabase checks were blocked at Cloud egress. The operator can verify the deployment ID, serving SHA, staging binding, Access and read-only baseline before rehearsal. [Current CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47838971931) · [Operator steps](DEPLOYMENT.md#pre-uat-entry-verification-at-main-4ae89de)

- December 8 PHT operator evidence confirms the React Pages deployment at `4d58908`, Access challenges, staging Strategist sign-in and the eleven-row private-bucket baseline. The first rehearsal row is partially complete. Exact version comparison, CSP, publishable-key provenance and roster approval remain open. [Current evidence and operator steps](DEPLOYMENT.md#pre-uat-entry-verification-at-main-4d58908)
