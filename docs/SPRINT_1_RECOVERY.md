# Sprint 1 recovery and Sprint 2 blocker audit

**3 December 2026.** Reviewed the working tree at `206180a`, including the existing uncommitted Sprint 2 shell. Recommendations require review before implementation. This audit made no database changes and inspected no hosted project. The findings and restart criteria below are historical. Sprint 1 subsequently received conditional development acceptance, D05/D07/D08 were approved for Sprint 2, and T03/T04 backend implementation is complete in PR #28. Independent review, frontend integration and hosted release gates remain pending. [Current handoff](HANDOFF.md#sprint-2-backend-and-development-acceptance)

## Findings and missing prerequisites

The React app uses Supabase Auth. The legacy Express app uses a separate PostgreSQL user table and JWT cookies. Its schema and access checks cannot enforce permissions on the Supabase app. The only SQL file found was `backend/schema.sql`. There is no canonical Supabase migration directory or verified migration history in this checkout.

| Prerequisite | Expected | Actual and source | Test evidence and remaining work |
|---|---|---|---|
| Supabase authentication | Invite-only login, persistent sessions, logout and recovery | [Client](../src/lib/supabase.ts), [login](../src/features/auth/Login.tsx) and [workspace](../src/components/layout/Workspace.tsx) wire password login, session events and local sign-out. Automatic URL session detection is disabled. Invitation and recovery completion paths and project signup settings are unverified. | Mocked valid/invalid credentials, reload and logout pass. Smoke-test actual Supabase and implement and test the approved invite/recovery flow. |
| Identity and profiles | Auth UUID linked to a protected profile, controlled creation and reconciliation | No profile migration or provisioning operation. [Legacy schema](../backend/schema.sql) stores its own users and password hashes. | No profile tests. Verify identity linkage, repeat provisioning and missing-profile denial. Preserve legacy data pending D09. |
| Active/inactive accounts | Live active-status checks deny disabled accounts, including requests with old tokens | [React routes](../src/app/App.tsx) check browser session presence. [Legacy routes](../backend/app.js) check database status at login, current-user lookup and account creation. | No Supabase deactivation or existing-token tests. Implement server-side checks and deactivation, then test with a token issued before the change. |
| Role and permission foundation | Protected Admin/Strategist grants, distinct from per-email duties | No Supabase role tables or helpers. Legacy schema allows admin and employee. React reads no system role. | No grant/revoke tests. Add canonical role storage and live grants with controlled bootstrap. |
| Strategist and administrator access | Active Admin with server-verified MFA can invite, deactivate and manage strategist grants. Strategist gains only approved access. | React admin route displays an unavailable placeholder. Legacy account creation checks active admin and creates employees with passwords. It supplies no evidence of Supabase invites, strategist grants, or MFA. | Mocked test sees placeholder only. Verify permitted admin operations, AAL1 denial, ordinary-user denial, and revocation with an already-issued token. |
| Row Level Security | Deny by default, review grants and exposed functions/views | No canonical Supabase RLS policies or grants found. The legacy schema supplies no Supabase policies. | No policy tests. Verify access with anonymous and ordinary authenticated identities through SQL and HTTP, including direct writes. |
| Authorization enforcement | Backend checks verified identity, live account, role and MFA as applicable. No user-editable metadata as authority. | React gates navigation and exposes no application data. Legacy server checks apply only to its own routes. No Supabase authorization API or protected operations found. | Browser route tests pass. Verify actual PostgREST/RPC and privileged function denials and lack of side effects. |
| Migration consistency | Pinned tooling, ordered canonical migrations, repeatable clean replay, synthetic seed and generated types | Only the legacy SQL dump exists. No Supabase migrations, seeds or generated database types found. Hosted schema or drift was not inspected. | No database replay run. Replay on a disposable local instance and compare generated types and reviewed migration history before touching staging. |
| Authentication tests | Real valid and invalid login, sign-out, invite and recovery | [Playwright](../tests/auth.spec.ts) intercepts Supabase token and logout calls and uses a synthetic token. [Unit tests](../src/lib/supabase-config.test.ts) validate browser configuration. | Verified mocked browser behavior and config checks. Add real isolated Auth integration tests for AC-01–03. |
| Unauthorized access tests | Deny anonymous and ordinary users, revoked roles, disabled accounts, missing MFA and direct privileged writes | Playwright checks anonymous route redirect and the unavailable admin screen for the synthetic session. No actual backend denial suite found. | Run SEC-01–03, SEC-05 and SEC-14 against the identity surface, with status and unchanged-state assertions. Sprint 2 adds cross-resource coverage under SEC-04. |

## Open decisions

The [decision register](REQUIREMENTS.md#decision-register) records zero approvals. The original Agile PDF (pp. 1–3, 7–14 and 23–25) is the functional baseline. [Source reconciliation](REQUIREMENTS.md#source-reconciliation) explains where the BPMD and models extend that baseline. The [permissions matrix](PERMISSIONS.md) and [workflow rules](WORKFLOW.md#assignment-and-brief-changes) supply proposed behavior, with the following decisions still open.

### D05 — Brand scope

- **Open question.** Strategist visibility, brand transfer and staff-directory eligibility, plus whether to adopt expanded FR-02 and FR-21/AC-21. US-02 limits Admin to managing Strategist access, US-04 says a Strategist views their brands, and US-05/07 organize work under its parent with duties assigned per email.
- **Options.** One managing Strategist per brand with scoped assigned-user access, or broader brand teams and production-role grants as modeled in the BPMD. Transfer could be excluded initially or added through an explicitly authorized, audited operation.
- **Recommendation.** One managing Strategist per brand. Assigned users see only their email and needed parent context. Provide a minimal active eligible staff directory to authorized roles. Defer expanded grants, team assignment and transfer until scope and authority are agreed. Product owner approval required.

### D07 — Validation and assignment rules

- **Open question.** Required brief/evidence fields, deadline semantics, assignment timing and compatible duties, including whether a Strategist who wrote copy may review it. US-06 requires a valid brief, US-07/09 prohibit designer/approver conflict, US-08 puts copy review with the Strategist, and US-13 shows the deadline when present.
- **Options.** Allow draft preparation and validate readiness at the relevant handoff, or require a complete brief, deadline and all assignments up front. A copy-authoring Strategist could self-review by explicit exception or require a different authorized reviewer.
- **Recommendation.** Title and brief for readiness, optional deadline with overdue state separate from progression, and valid evidence and an active next assignee at the applicable handoff. Enforce designer/approver separation and deny copy self-review pending a reviewed alternative. Confirm exact field and evidence rules before exposing mutations. Workflow owner approval required.

### D08 — Reassignment

- **Open question.** Who may replace inactive assignees, what prior contributors can still access, and how changes affect submitted or approved work. US-07 establishes per-email assignment, US-09 preserves separation, US-14 requires handoff, and US-19 requires history. The original requirements do not specify transfer of access or approval invalidation.
- **Options.** Allow audited changes to future duties only, or allow submitted/approved work to be reassigned under explicit invalidation and re-review rules.
- **Recommendation.** Let the managing Strategist replace eligible future-duty assignees, including replacing inactive assignees with active staff. Lock and version the change and record it atomically. Revoke access derived solely from the old assignment while preserving authorship and history. Keep submitted or approved material protected until post-submission rules are agreed. Prevent the original submitter from becoming their own approver. Workflow owner approval required.

## Confirmed single migration owner

The team confirmed Agent 1 as the sole canonical Supabase migration owner. Agent 1 alone authors and integrates canonical migration files, RLS and schema-derived types. Agent 2 owns frontend implementation and consumes approved contracts. Agent 3 retains workflow specifications, integration, tests, and deployment coordination and reviews migration PRs. Agents 2 and 3 can submit requirements, test cases and review feedback. Queue schema requests with Agent 1 and serialize migration PRs on the agreed base. Require a second reviewer and clean replay evidence before merging. Review the plan before implementation.

## Prioritized recovery plan and acceptance criteria

1. **P0 — Approve the gates.** Migration ownership is recorded above. Confirm the invite-only identity contract and the D09 coexistence and staging decisions. Record D05, D07 and D08 with approver, date, scope and acceptance tests. Keep the legacy app and data in place.
2. **P1 — Make the foundation reproducible.** Pin working CLI/runtime tooling, establish the canonical migration sequence and synthetic fixtures, and generate database types. Acceptance: the same reviewed sequence builds a fresh disposable Supabase database twice, expected constraints and grants match, and a regenerated type diff is clean.
3. **P1 — Enforce identity and privileges.** Implement profile lifecycle, active checks, Admin/Strategist grants, deny-by-default RLS, and privileged operations for invites, grant/revoke and deactivation. Verify server-side MFA and last-admin protection. Acceptance: a verified active MFA Admin succeeds, ordinary and AAL1 users are denied, a stale token loses access immediately after deactivation or applicable revocation, and no denied request changes protected data. Validate reconciliation on a partial provisioning failure and prevent public signup.
4. **P1 — Add real integration evidence.** Run AC-01–03 and identity-related security checks against disposable synthetic environments. Exercise real login, logout, invite/recovery, no-profile and inactive users, direct API access, and attempted direct role/profile writes. Require build, typecheck, unit, browser and database checks in review. Preserve the mocked tests as frontend regression coverage.
5. **P2 — Verify staging or record the exact blocker.** Confirm the private repository destination, isolated synthetic Supabase target, restricted Pages access, and SMTP with approved redirect URLs. Run hosted smoke tests when authorized and record the actual URL or remaining blocker. Keep service credentials server-side.
6. **Sprint 2 restart gate.** Retain the existing route, reusable [EmailWorkspace](../src/features/emails/EmailWorkspace.tsx), labeled Brief/Deadline/Assignments placeholders and their mocked test. Core migrations, scoped CRUD, assignments, validation and two-user API tests remain incomplete. Resume after the reviewed Sprint 1 identity/RLS evidence and applicable D05/D07/D08 approvals. Require two scoped users/resources, permitted CRUD, invalid parent rejection, cross-scope read/write and assignment denial, and concurrency-safe incompatible-duty rejection. Hand Sprint 3 a reviewed email version and assignment contract only after these checks pass.

## Audit execution

Ran lint, typecheck, build, eight unit tests and three Playwright tests using system Chromium against the working tree. All passed. Database checks were unavailable because the checkout supplies no canonical Supabase migrations or database test suite. No hosted deployment or production test was attempted.

### Agent 1 Data API verification

**Data API connectivity — PASSED.** Both `SUPABASE_URL` and `SUPABASE_ANON_KEY` were present in Codex Cloud. After the environment was updated, the proxy returned CONNECT 200 and Supabase returned HTTP 200 with body `[]` for `GET /rest/v1/test_table?select=*&limit=0`, using the anon key in both headers and `Accept-Profile: public`.

The initial request was blocked by the Cloud proxy with CONNECT 403 before it reached Supabase. The retry resolved that network blocker. The supplied SQL Editor evidence confirms `public.test_table` has zero rows and RLS is enabled without `FORCE ROW LEVEL SECURITY`.

- **Security finding, requires review:** `test_table_public_read` is a `SELECT` policy for `anon` and `authenticated` with `USING (true)`. This policy imposes no row-level restriction on either role.
- **Security finding, requires review:** Both roles have `SELECT`, `REFERENCES`, `TRIGGER`, and `TRUNCATE` privileges. The latter three exceed the read-only needs of the smoke test. PostgreSQL RLS does not govern `TRUNCATE`. No exercise of these privileges through the Data API was verified.
- **Anonymous row visibility — NOT EMPIRICALLY VERIFIED.** The table is empty and the request set `limit=0`.
- **Application-table RLS, authentication enforcement, and cross-user isolation — PENDING.**
