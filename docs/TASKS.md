# Seven-day backlog and sprint prompts

**Status:** Sprint 0 documentation review is complete. Sprint 1 has conditional development acceptance based on verified isolated identity evidence. Private repository, hosted staging, email delivery, operational acceptance and scoped dashboard evidence remain open. Sprint 2 passed independent development review. Sprint 3 is approved for development at `98ea070`. Hosted release gates remain open. The original Agile plan uses Scrum and a three-week first sprint. This compressed plan is proposed in response to the new seven-day target. Confirm team availability and use parallel workstreams after shared contracts are stable.

## Team ownership

Assignments and availability remain proposed. The guide sketches four workstreams; this plan groups them into three pending confirmation.
| Workstream | Suggested owner |
|---|---|
| A — Database, backend, security | Agent 1 (confirmed sole canonical Supabase migration owner) |
| B — UI, core frontend, stakeholder feedback | Fahmi Petillan |
| C — Workflow integration, QA, repository/deployment | Duke Paquit |
All contribute to tests/documentation; redistribute according to actual availability. Agent 3 retains repository, integration, and deployment coordination. Agent 1 alone authors and integrates canonical migrations. A owns SQL and RLS contracts, B consumes approved types and scoped reads, and C integrates workflow actions and tests against the shared email/version contract. Review each other's PRs. Daily short stand-up and demo; board: Backlog → To Do → In Progress → Review/Testing → Done. One main task in progress per person; no unreviewed merge.

## Backlog
| ID | Sprint | Task / story IDs | Owner | Status | Exit evidence |
|---|---|---|---|---|---|
| T00 | 0 | Validate baseline, decisions D01–D09, target stack, contracts | All | Source and contract review complete; open decisions tracked | [Handoff](HANDOFF.md); see the [decision register](REQUIREMENTS.md#decision-register) for approved and open scope |
| T01 | 1 | Scaffold repo, UI shell, CI, staging | B/C | Local shell built; hosted staging blocked | Local CI commands and Pages artifact verified. D09 placement, approved private destination and verified staging access remain open. See [handoff](HANDOFF.md). |
| T02 | 1 | Auth, profiles, roles, RLS foundation, Admin invite/access US01–03 | A | Migration 1 accepted. Migration 2, lifecycle frontend, and security corrections merged. Corrected isolated live run passed. Hosted acceptance pending. | The fresh Migration 1 replay matched the catalog, all 69 live assertions, and generated types. Migration 2 passed Edge and local PostgreSQL security checks. Mocked frontend coverage includes callback session switches, rejected sessions, missing MFA factors, and selection among existing factors. PR #24 adds credential-free SQL CI and live runner coverage for callback isolation and operator-approved factor recovery. Independent artifact inspection confirmed all 112 assertions passed, including callback isolation, pending-invitation recovery, and approved-factor enforcement. It also confirmed successful cleanup. Hosted staging and mail, operational approvals, and scoped dashboard evidence remain open. [Corrected live run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47333989601) [Runner plan](MIGRATION_2_LIVE_VERIFICATION.md) · [Verified replay](https://github.com/ProjectsforIIT/CCC181/actions/runs/47193874963/artifacts/15770025340) · [Migration 2 implementation](MIGRATION_2_IDENTITY_LIFECYCLE.md) |
| T03 | 2 | Brand/flow/email schema and management US04–05 | A/B | Accepted for development | D05 approved. Isolated backend scope, parent integrity and versions passed. Mocked browser coverage includes scoped dashboard and brand/flow/email management. |
| T04 | 2 | Brief/deadline/assignments US06–07 | A/C | Accepted for development | D07/D08 approved. Isolated backend checks passed. Mocked browser coverage includes drafts, deadlines, staff paging, separation, replacement, conflicts and existing-session scope changes. |
| T05 | 3 | Copy/design submission + approvals + revision US08–10 | A/C | Accepted for development | PR #33 resolves D07. The direct authenticated API rejects malformed links with unchanged state, version, evidence and history. |
| T06 | 3 | Client approval, build/check/deployment US11–12/15 | A/C | Accepted for development | Mocked browser cases cover client hold and revision, fresh review, build correction, passing Check and deployment confirmation. |
| T07 | 3 | Handoff + status/next action/history recording US13–14/19 | B/C | Accepted for development | Mocked browser cases cover scoped next actions, history paging, stale versions and identical-request retry. Scoped handoffs and combined history verified against isolated PostgREST. |
| T08 | 4 | Private attachment handling US16 | A/C | Accepted for development | D09 attachment scope approved. Mocked frontend and isolated API/handler checks passed. All 44 isolated real Auth, Storage and Edge Runtime assertions passed. Hosted cleanup scheduling remains open. [Live evidence](https://github.com/ProjectsforIIT/CCC181/actions/runs/47673182533) |
| T09 | 4 | Dashboard, search/filter, detail/history US03/13/17–19 | B | Accepted for development | Scoped filters, counts, literal search, UUID paging and flow navigation verified. Independent development acceptance is recorded in HANDOFF. |
| T10 | 4 | Completed/archive view US20 | B/A | Accepted for development | D01/D03 approved. Isolated API and mocked frontend tests cover scoped visibility, version conflicts, retained history, and restore to completed. |
| T11 | 5 | Full functional/security/integration/UAT, fixes | All | APPROVED for isolated internal validation at dbcbb34. Cross-tab and logical recovery passed. Stakeholder UAT and hosted release gates remain open. | [Test report and verdicts](TEST_REPORT.md) |
| T12 | 6 | Backup/restore, production config, release docs, smoke | All | Staging backend released through migration 11. Pre-UAT rehearsal prepared. | Verify the protected Pages app build and run the approved hosted rehearsal. Scheduled cleanup, hosted-source recovery, stakeholder UAT and production approval remain pending. [Deployment evidence](DEPLOYMENT.md#current-sprint-6-evidence) · [Rehearsal](PRE_UAT_REHEARSAL.md) |

## Delivery and handover dependencies

- D09 remains open for separate hosted synthetic staging, legacy cutover, company production ownership and billing, privileged account provisioning, and operational handover. Use the [production handover checklist](DEPLOYMENT.md#8-production-handover-checklist) as the T12 acceptance evidence, including restore testing, developer access removal, and company sign-off.
- Agent 1 owns backend security and the canonical migration sequence. Agent 2 owns frontend and UI/UX. Agent 3 coordinates workflow integration, testing, CI/CD, staging, and deployment. The proposed company operators take over production after acceptance under the one-time sale agreement.
- Continue local setup with the pinned CLI and tracked config on a Docker host with adequate storage. The verified isolated runner satisfies the Sprint 1 development prerequisite. Full hosted acceptance remains a release gate.

## Dependencies

- T03–T04 use the accepted Sprint 1 identity baseline and approved [D05/D07/D08 decisions](SPRINT_2_DECISIONS.md). The merged email workspace passed independent development review.
- Foundation layout (T01) depends on the D09 repository decision. Auth and protected database operations (T02) depend on the identity/permission contract. Route shared SQL work through Agent 1. Agree on typed fixtures before UI work runs alongside backend work.
- T03 precedes T04. The frontend uses the [Sprint 2 frontend contract](SPRINT_2_BACKEND_CONTRACT.md) for forms and scoped reads. Independent review is recorded in the handoff.
- Workflow (T05–T07) follows a stable email/duty contract and applicable D04/D06–D08 decisions.
- Supporting features (T08–T10) depend on approved scope/security contracts, plus D09 for assets, D02 for search, and D01/D03 for completed/archive behavior.
- T11 verifies the integrated release scope. T12 depends on T11, recorded UAT/sign-off, verified recovery and release authorization.

## Copy-paste sprint instructions
For every session start with `Read AGENTS.md and docs/HANDOFF.md. Execute Sprint N in docs/TASKS.md only.` The blocks below are the actual instructions for that agent. Always update task status and handoff, run tests, commit/submit PR where authorized, and stop at the exit gate. Avoid rereading original PDFs unless resolving discrepancies.

### Sprint 0 — Day 1, first few hours: validation
Read REQUIREMENTS, ARCHITECTURE, DATABASE, WORKFLOW, PERMISSIONS. Use the verified source references in REQUIREMENTS to review open decisions. Preserve US-01–20. Record actual approvals, team availability, critical blockers, shared interface contracts and accepted schedule. Do not regenerate prefilled docs without a reason. No application coding in this step. Exit: approved core schema and access/workflow contracts, unresolved decisions assigned owner; no dependent work on open security decisions.

### Sprint 1 — Days 1–2: foundation
Read ARCHITECTURE, DATABASE (auth), PERMISSIONS, DEPLOYMENT, TESTING (AC01–03/SEC). Initialize Vite/React/TypeScript, install minimal stack, lock dependencies, scaffold routes/shared components and low-fidelity views. Configure local Supabase migrations, seed controlled test admin, invite-only Auth, profile/role permissions, Admin user creation and strategist grant/revoke; MFA and account deactivation. Configure CI and staging with synthetic data. Test login, invalid login, unauthorized Admin actions, revocation and secrets exposure. Exit: secure foundation, staging URL or recorded hosting blocker, documented commands and stable role interface.

### Sprint 2 — Days 2–3: core records
Read REQUIREMENTS US04–07, DATABASE, PERMISSIONS, TESTING relevant cases. Implement relational schema/migrations, scoped brand/flow/email creation and management, brief, deadline, per-email assignments and conflict detection. Build forms and typed data interfaces. Test parent constraints, duplicate/conflicting assignment, different brand/email access and revoked access. Exit: core records work end-to-end; assignment and email version interfaces stable; no privilege leaks.

### Sprint 3 — Days 3–4: workflow
Read WORKFLOW, PERMISSIONS, DATABASE, TESTING AC08–15/SEC. Implement transactional transition RPC, immutable submission/review/client records, version/idempotency checks, revisions, external client hold/approval, build/check and deployment recording. Reuse email workspace; handoff appears automatically to next user and records history. Enforce latest evidence, self-approval prohibition and next-assignee availability. Test happy path, every revision/hold/retry, unauthorized direct mutations, stale/concurrent requests. Exit: complete tested state machine; no critical transition failure. Only use agreed D04/D06/D08 decisions.

### Sprint 4 — Day 5: feature completion
Read REQUIREMENTS US13/16–20, DATABASE, PERMISSIONS, TESTING relevant cases. Finish scoped dashboard, search/filter, deadline/next-action, private attachments and history. Implement authorized completed/archive view only under D01/D03. Integrate all features, run regression checks. No unapproved integrations or UI polish beyond usable baseline. Exit: all 20 stories implemented or explicitly blocked; freeze feature work, record gaps and release impact.

### Sprint 5 — Day 6: validation

Sprint 4 is frozen at main `3da0442`. Sprint 5 verification and UAT may begin. Hosted release gates, cleanup scheduling and deferred workflow policies remain open.
Read TESTING, PERMISSIONS, WORKFLOW, HANDOFF. Run full AC/SEC suites, lint/typecheck/build and E2E on isolated environment. Include direct API/Storage, cross-user, revoked access, concurrency, stale reviews, data isolation and recovery prerequisites. Conduct stakeholder UAT if available; never fabricate sign-off. Fix critical/high defects, add regressions, create docs/TEST_REPORT.md with actual results and release recommendation. Exit: release candidate only if critical tests pass and scope decisions resolved; otherwise staging only.

### Sprint 6 — Day 7: deployment/turnover
Read DEPLOYMENT, TESTING release gates, HANDOFF and TEST_REPORT. Verify separate environments, auth SMTP, backups of DB/auth configuration and files, restore drill, production settings, stakeholder approval and explicit deploy authorization. Deploy approved commit, run smoke tests, verify access and capture URL if available. Prepare concise user/admin operation guide and rollback plan. Do not deploy real client data or retire existing tools without sign-off. Exit: documented production release or safe staging/demo with precise blockers.

## Schedule control
Day 1 staging foundation; Day 5 feature freeze; Day 6 testing; Day 7 release decision. Sprints overlap only on independent tasks. If schedule slips, agree scoped release with client and record deferred stories; never remove access control or required workflow gates. Update this backlog and HANDOFF after each PR/sprint.
