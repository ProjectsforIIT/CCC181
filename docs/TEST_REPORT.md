# Sprint 5 test report

## Target and verdicts

The 7 December 2026 review targets frozen main `aae8a39457c19bf6e609d7f18b6d760dd3b408f8` (PR #39). The Sprint 5 integration changes merged in [PR #40](https://github.com/ProjectsforIIT/CCC181/pull/40). Supabase replay uses disposable, loopback-only services on GitHub-hosted Ubuntu and synthetic identities/files. The existing canonical migrations and reviewed contracts are preserved.

| Decision | Verdict |
|---|---|
| Internal validation | **APPROVED** for the isolated T11 scope at `dbcbb34`. Final main CI, retained application evidence, focused cross-tab verification and representative logical recovery passed. |
| Client demonstration | Role-based script prepared. No stakeholder session or demonstration was conducted. |
| Production readiness | Held. Stakeholder UAT, hosted release gates and operational recovery acceptance remain pending. |

## Executed checks and evidence

| ID | Environment, target and commands | Actual result |
|---|---|---|
| CI | GitHub-hosted Ubuntu, exact main `aae8a39`, Node 24. `npm ci`, lint, typecheck, Vitest, build, comparator, identity and attachment handler tests, Chromium, replay guards, recovery tests and `run_lifecycle_postgres_ci.sh` for lifecycle and Sprint 2–4 API. PostgreSQL 17.12 and PostgREST 16.6. | All three jobs passed. The accepted regression count is 8 Vitest and 34 mocked Chromium tests. PostgreSQL/PostgREST uses synthetic Auth rows and signed local tokens. [Exact-main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47675856803) |
| I69 | Accepted Migration 1 disposable authorization and replay. | All 69 assertions and the catalog/type comparison passed. Historical identity baseline. [Authorization](https://github.com/ProjectsforIIT/CCC181/actions/runs/47153319649) · [Replay](https://github.com/ProjectsforIIT/CCC181/actions/runs/47193874963/artifacts/15770025340) |
| I112 | GitHub-hosted disposable Supabase, reviewed three-migration lifecycle prefix, `da9bb72`. | 112 assertions passed, including real Auth/Edge browser invitation and recovery callbacks, factor enforcement, revocation and cleanup. Historical end-to-end evidence for this prefix. Fresh replay at frozen main also passed. [Run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47333989601) · [Artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47333989601/artifacts/15839337718) · [Fresh replay](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676813061) |
| S44 | GitHub-hosted disposable Supabase CLI 3.5.0, accepted Sprint 4 Storage source, `sprint_4_storage_live.py`. | 44 real Auth/PostgreSQL/PostgREST/Storage/Edge API assertions and cleanup passed. Archive/restore retained exact bytes. [Run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47673853485) |
| S5 | GitHub-hosted disposable Supabase CLI 3.5.0 and Chromium, PR #40 commit `9fb202d`. Runs the existing Storage assertions plus browser sign-in, dashboard, upload/download and account switching. | Storage, real Chromium and teardown job passed. Regression and audit jobs passed. GitHub lists the retained artifact. The worker proxy blocked downloading its ZIP for independent inspection. [Isolated job](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676469108) · [Artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676469108/artifacts/15999585184) · [Regression and audit jobs](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676469079) |
| S5 workflow | PR #40 `d982095`, same runner and services, with real-browser record creation, assignments, revisions, handoffs, deployment, search, archive and restore. | Passed, including all approved workflow stages, copy/design/client/build revisions, assignment handoffs, archive/restore and cleanup. [Runner](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676767905) · [Artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676767905/artifacts/15999290731) · [Regression jobs](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676767849) |
| S5 combined | GitHub-hosted Ubuntu, Node 24, Supabase CLI 3.5.0 and Chromium at `0c8a4bb`. Replays all canonical migrations, runs the preserved 44 Storage checks, then drives the UI with real Auth, PostgreSQL, PostgREST, Storage and both Edge Functions. | Passed. Admin MFA, invite, captured callback, activation and sign-in, grant/revoke/deactivation in the employee browser, history navigation and literal brief rendering passed alongside the previously verified workflow. All three regression and audit jobs passed. [Combined runner](https://github.com/ProjectsforIIT/CCC181/actions/runs/47677406559) · [Sanitized artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47677406559/artifacts/15999955993) · [Checks](https://github.com/ProjectsforIIT/CCC181/actions/runs/47677406426) |
| Keyboard | PR #41 `d0665fb`, targeted baseline regression and updated mocked Chromium suite. | Baseline reproduced missing skip-to-main access. After correction all 35 Chromium cases and all three GitHub CI jobs passed. [Correction](https://github.com/ProjectsforIIT/CCC181/pull/41) · [CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47676537337) |
| Audit | Cloud Node 24, frozen `package-lock.json`, `npm audit --cache /workspace/.ccc181-npm-cache --json`. | Exit 0. Zero npm advisories across all reported severities. PR #40 adds a high-severity CI gate. |
| Python guards | Cloud checkout, `python3 -B -m unittest discover -s supabase/tests -p 'test_*.py'`. | 20 passed. |
| Build review | Cloud, Sprint 5 integration checkout, `npm run build`, generated bundle scan and `dist/_headers` inspection. | Build and targeted scan passed. Scope covers common Supabase/JWT credential formats and generated policy. Hosted HTTPS, CSP enforcement and deployed log inspection remain external gates. |

## Functional coverage

“Mock” means existing Playwright browser checks with mocked Supabase. “API” means disposable PostgREST or the live Storage matrix. Results below carry forward from accepted evidence. The final integrated-browser gaps remain visible.

| Acceptance IDs | Evidence and remaining gap |
|---|---|
| AC-01 | I69/I112 and mock cover invitation, confirmation, password activation and login. S5 combined passed approved-factor MFA, an Admin-originated invitation, real activation and employee sign-in. Hosted SMTP pending. |
| AC-02 | I112 and mock cover grant/revoke and same-token denial. S5 combined passed Admin grant/revoke and deactivation with the existing employee browser session. |
| AC-03 | I69/I112, CI, mock and accepted Sprint 4 live API counts cover login, row scope, filters and reassignment. S5 verified real browser scope and account switching. Full multi-role browser coverage pending. |
| AC-04–05 | CI, mock and S44 verify ownership, hierarchy and validated relationships. S5 workflow passed real browser creation through all three forms. Invalid-parent denials remain evidenced at the API layer. |
| AC-06–07 | CI and mock cover brief/version updates, assignment constraints, scope and revocation. S44 creates a real assignment through the RPC. S5 workflow passed browser brief edit and four per-email duty assignments. The designer/approver conflict is covered at API and mocked UI layers. |
| AC-08–10 | CI and mock cover immutable copy/design revisions, authorized current-evidence review, cross-stage rejection and valid transitions. S5 workflow passed the corresponding approved actions through the real UI. |
| AC-11–12 | CI and mock cover pending/revision/fresh approval before Build and authorized Builder completion. S5 workflow passed the corresponding approved actions through the real UI. |
| AC-13–14 | CI and mock cover scoped status/deadline, next action, handoff and atomic history. S5 workflow passed real browser handoffs between active user sessions. CI and mock retain deadline and exact queue-state assertions. |
| AC-15 | CI and mock cover Check fail/pass and pending/explicit deployment confirmation. S5 workflow passed the corresponding approved actions through the real UI. |
| AC-16 | S44 and mock cover upload, retrieval and archival persistence. S5 verified browser byte round-trip. Separate application redeploy retention pending. |
| AC-17–18 | CI and mock cover scoped filters/counts, cursor reset and literal search. S5 workflow verified scoped search. Combined filter and pagination coverage remains API and mocked browser. |
| AC-19–20 | CI, S44 and mock cover ordered history, archive/restore, scope and retention. S5 workflow verified scoped completion listing, archive/restore and the resulting history entries. |

## Mandatory security and applicable NFRs

| Controls | Evidence and residual gaps |
|---|---|
| SEC-01–04, SEC-14, NFR-P06 | I69/I112, CI, mock and S44 cover invite-only Auth, anonymous and ordinary-user denials, approved-factor MFA, last-Admin protection, live role/account/session checks and cross-scope isolation. S5 combined passed the allowed Admin journey. Negative factor, wrong-role and last-Admin cases retain I112 and API coverage. |
| SEC-05–09, NFR-P02 | CI API checks direct mutation grants, reviewer separation, missing prerequisites, stale and competing writes, retry idempotency, immutable audit and rollback under synthetic sessions. S5 combined passed the allowed multi-user workflow. Negative mutation, concurrency and audit fault cases retain isolated API coverage. |
| SEC-10–11, SEC-16, NFR-P03 | CI, mock and S44 cover private Storage, direct read/write/delete denial or no effect, no-store delivery, content/size/name validation, visible archive scope and restore. Separate redeploy, cleanup scheduling and release operations remain open. |
| SEC-12 | CI checks server validation and invalid links. Static frontend review found React interpolation and HTTPS-only validated external design links, with no raw HTML sinks. S5 combined verified literal HTML-like brief text in the assigned employee view. A broader input/XSS matrix remains uncovered. |
| SEC-13, NFR-P01 | Reviewed RLS on seven app tables, explicit revokes and fixed search paths on public SECURITY DEFINER functions, service-only Storage transport and CSP/header generation. Audit found zero npm advisories. Bundle scan result above. Deployed HTTPS, header enforcement and deployed log scan pending. |
| SEC-15 | Mock verifies logout and route denial. S5 verified same-browser account switching and direct protected link denial. S5 combined verified Back/Forward and active-session role revocation/deactivation. Broader browser cache modes remain uncovered. |
| NFR-P05 | Sprint 4 mobile and error-state regressions passed. A missing skip link was reproduced (medium usability). PR #41 adds the skip link and a keyboard regression. Independent review remains pending. Broader keyboard and assistive-technology review and UAT remain pending. |
| REC-01, NFR-P04 | Representative logical backup and restore passed with separate Storage bytes, sampled workflow history, Auth and scope verification. Hosted operational RPO/RTO acceptance remains pending. |

Static backend review found no confirmed critical or high issue. A history-check run failed because the browser test used the Strategist queue heading for an employee dashboard. The locator was corrected to the employee heading. The first combined run also used a different origin from the reviewed invitation capture adapter and was corrected to reuse the reviewed loopback origin. Both corrected checks passed. [History harness run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47677084663) · [Invitation harness run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47677353998) Preserve fail-closed policies for dual-role Check, alternative copy reviewers, and replacement of disabled contributors whose duties already produced evidence. No conclusion about undiscovered defects follows from the partial integrated coverage.

## Role-based UAT and demonstration script

Use the implemented application with synthetic data in a disposable stack. Preconditions are an operator-approved MFA Admin, two Strategists with separate brands, distinct test staff for each assigned duty, an unassigned participant, local mail capture and a small synthetic PDF. Record date, commit, participant role, observed behavior, pass/fail, defect link and stakeholder sign-off for each row.

| Roles | Steps | Expected | Actual |
|---|---|---|---|
| Admin and new employee | Sign in, complete approved TOTP challenge, invite a synthetic employee, open captured invitation, activate and sign in. Grant and revoke Strategist while the employee stays signed in. Deactivate a separate fixture. | Invitation works once, work access updates with the live role, and disabled account loses access. | Pending stakeholder UAT |
| Managing Strategist and staff | Create brand, flow and email, save title/brief/deadline, assign distinct duties, filter by stage/status and search. Open assigned detail as assigned staff and try the same link as unrelated staff and another Strategist. | Owned and assigned work appears as scoped. Unrelated records and counts remain hidden. | Pending stakeholder UAT |
| Copywriter, Strategist, Designer and Approver | Start Copy, submit, request revision, resubmit and approve. Submit design, request revision and approve replacement. Record client pending, revision and final approval after updated evidence. | Revisions remain visible as immutable history. Each successful action updates handoff. Build stays blocked until current approvals. | Pending stakeholder UAT |
| Builder and managing Strategist | Complete Build, fail Check, correct and pass Check, record pending deployment, then explicitly confirm deployment. | Failed Check reopens Build. Completed work records the deployment outcome and ordered history. | Pending stakeholder UAT |
| Assigned staff and Strategist | Upload and download a PDF before deployment. Archive completed work, verify ordinary access disappears, restore and download the same bytes. | Private attachment and history survive archive/restore. Scoped counts and search update. | Pending stakeholder UAT |
| All roles | Use keyboard to reach main content, submit a form, recover from an error, sign out and switch users on the same browser. | Focus is visible, errors are actionable and no previous-user content is exposed. | Pending stakeholder UAT |

## T11 follow-up on merged main

PR [#40](https://github.com/ProjectsforIIT/CCC181/pull/40) merged at `120ae62` and PR [#41](https://github.com/ProjectsforIIT/CCC181/pull/41) merged at `e795fb5`. Reviewed the merged integration and keyboard changes. All three [main CI jobs](https://github.com/ProjectsforIIT/CCC181/actions/runs/47678155716) passed at `e795fb5`, including the keyboard regression and the 35-case mocked Chromium suite. The disposable full-stack extension at `41077b9` passed after isolating the shared-tab finding. The companion CI jobs passed. The test-only extension and evidence are in [PR #42](https://github.com/ProjectsforIIT/CCC181/pull/42). [Live run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47679374764) · [Companion CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47679375033)

| Follow-up | Coverage and boundary |
|---|---|
| Multi-role negative access | Retained SQL/PostgREST asserts Strategist/Copywriter self-review denial and Strategist/Builder fail-closed behavior, duties separation, wrong-role requests, and same-token scope changes. The follow-up passed with a real browser account with two duties denied access to Administration while retaining its own email access. |
| Input and rendering | The follow-up verified literal bracketed markup in brand, flow, email title, and brief. The retained suites cover unsafe design URLs and disallowed attachment types and sizes. Chromium coverage is bounded to those fields and the exercised routes. |
| Browser cache | Same-tab sign-out, account switch, Back/Forward and reload cover the selected Chromium path. Two attempts to establish the existing worker session in a second tab failed before the switch. The focused run below subsequently passed shared-tab isolation. No unauthorized disclosure was observed in the earlier diagnostics. Offline cache and other engines remain unmeasured. [First diagnostic run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47678875438) · [Second diagnostic run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47679132301) |
| Attachment persistence | The follow-up replaced the frontend process on the same loopback origin with the backend running, then downloaded the pre-existing object and matched the bytes. This exercises local application process replacement. The existing production build requires a hosted Supabase origin and the production client rejects loopback. The disposable run exercises Vite process replacement. Hosted artifact deployment remains a separate release gate. |
| Keyboard | The follow-up passed Tab, Enter and focus on the main landmark against real Auth. The merged mocked regression covers the skip link and subsequent keyboard access. Screen-reader and stakeholder accessibility checks remain pending. |

### Isolated recovery drill preparation

Use two separately named disposable Supabase CLI 3.5.0 stacks on a GitHub-hosted runner. Configure distinct loopback ports or execute the two stacks sequentially with separately retained archives. Seed a synthetic active employee, a scoped brand, an email and one finalized PDF, then record canonical migration versions, row counts, object metadata and SHA-256 of the downloaded PDF. Record source snapshot time.

Export PostgreSQL with matching major-version `pg_dump` and capture object bytes separately. Use an ephemeral encryption key held in runner memory or a runner-only file and protect the archives before retention. Bootstrap the fresh target with the same canonical migrations and restore via the supported PostgreSQL/Supabase path. Restore object bytes using a test-only privileged import. Verify the restored metadata, byte hash, an authorized read and an unrelated user denial before timing recovery completion. Retain sanitized counts, checksums and timing, then destroy both disposable stacks and ephemeral materials.

The representative drill was executed as recorded below. Hosted operational acceptance separately requires approved RPO/RTO, retention, ownership, backup custody and a hosted recovery exercise.

## T11 recovery and cross-tab execution

PR [#42](https://github.com/ProjectsforIIT/CCC181/pull/42) merged at `dbcbb34`. All three [final main CI jobs](https://github.com/ProjectsforIIT/CCC181/actions/runs/47680266092) passed. [PR #43](https://github.com/ProjectsforIIT/CCC181/pull/43) contains the focused follow-up.

The synthetic logical drill exports the selected Auth and application tables in dependency order, independently encrypts the database archive and attachment bytes in memory, and removes the source stack before starting the restore target. It verifies the replayed migration history, table counts, password-based sign-in, workflow history, an authorized record and file read, an unrelated identity's denials, and the attachment SHA-256. Its timing covers backup and fresh-target startup through verification. The drill scope excludes hosted recovery, operational RPO/RTO commitments, and full-platform backup coverage.

| Check | Result at test commit `650a077` |
|---|---|
| Real Chromium cross-tab | **Passed.** A fresh context established the worker session in the first and second tabs. Both displayed the assigned email. Signing out in the first tab cleared protected content in the second tab. Signing in as the unrelated employee propagated to the second tab, where reopening the old record showed denial. The focused fixture did not reproduce the prior composite-harness failures. The exact earlier failure mechanism remains unproven and no application defect was confirmed. |
| Logical backup and restore | **Passed.** Encrypted backup took **1.822 s**. Source removal, fresh target startup, restore and verification took **18.670 s** together. Restored fixture counts across 11 selected tables, Auth by password, workflow history, assigned access and unrelated denial all passed. Restored PDF SHA-256 matched `3c00f04bac265e8b4f07869076b7aba439bf405b25632c81d8fea0ad0b6ad98a`. Cleanup verified removal of both stacks' labeled containers, volumes and networks. |

[GitHub-hosted drill](https://github.com/ProjectsforIIT/CCC181/actions/runs/47680646548) · [Sanitized evidence artifact](https://github.com/ProjectsforIIT/CCC181/actions/runs/47680646548/artifacts/16000509312)

Stakeholder UAT remains pending. The demonstration script is prepared for synthetic use. Hosted recovery and production release acceptance remain separate.
