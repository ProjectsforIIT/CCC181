# Testing and acceptance plan

**Status:** Application and UAT checks are planned. Sprint 0 verified the documentation only. See [HANDOFF](HANDOFF.md#validation). Acceptance conditions trace original Agile pp. 9–14 and the requirements mapping. All tests use synthetic data in isolated local/staging environments. Do not use secret/service keys to simulate ordinary users. Seed two managed brands, multiple flows/emails, Admin, two Strategists, assigned staff, unassigned and disabled staff; create distinct designer/approver identities and a user with different duties across two emails.

## Functional acceptance tests
| ID | Scenario | Expected evidence |
|---|---|---|
| AC-01 | Admin invites valid staff; staff completes invite/login | Account/profile created, confirmation, login success |
| AC-02 | Admin grants then revokes strategist | Access enabled then denied, including existing session, persisted grant change |
| AC-03 | Valid/invalid login and scoped dashboard | Valid auth, invalid rejected, only relevant work |
| AC-04 | Strategist creates/opens brand | Saved brand and correct work listing |
| AC-05 | Create flow then email, invalid parent | Correct hierarchy shown; invalid FK/scope rejected |
| AC-06 | Save/update brief; assigned user opens | Latest valid brief visible; unauthorized edit denied |
| AC-07 | Assign roles per email; same designer/approver attempt | Valid assignment shown; conflict denied; another email can have different duty |
| AC-08 | Submit copy, request revision, resubmit, approve | Immutable revisions; strategist reviews latest; design opens only after approval; copy self-review handled under D07 |
| AC-09 | Submit design, reject/resubmit/approve; self-approve attempt | Approved copy required; assigned distinct approver only |
| AC-10 | Try stage skip and then valid transition | Illegal request fails without changes; valid state/history saved |
| AC-11 | Record ordinary client pending then approval; separately record an outstanding client revision | Ordinary pending blocks Build until valid approval. An outstanding revision keeps Build unavailable, including after a later pending update. Test the agreed D06 clearance/rework route once approved. |
| AC-12 | Builder completes assigned build | Build details/status displayed, Check opens, confirmation |
| AC-13 | Assigned user views detail, deadline, next action | Correct current stage, status, deadline and responsible next step |
| AC-14 | Complete/approve current stage | Next user's actionable list updates, history records handoff |
| AC-15 | Fail/pass Check; pending then deployed | Failed check returns Build (D04); pending remains; deployed recorded and shown |
| AC-16 | Upload valid file and retrieve after redeploy | File linked, listed, accessible by authorized user; confirmation |
| AC-17 | Filter by status/stage, change/clear | Correct scoped result set refreshed |
| AC-18 | Search matching/nonmatching flow or email name (D02) | Correct scoped hits, no-result feedback, details accessible |
| AC-19 | View previous task history after several transitions | Ordered immutable events, actor/action/time visible as allowed |
| AC-20 | Authorized managerial user lists completed/archived (D01/D03) | Correct scoped list and detail/history; archive lifecycle as approved |

## Security and data integrity tests (mandatory)
| ID | Attack/edge case | Pass criterion |
|---|---|---|
| SEC-01 | Anonymous reads/writes/RPCs/storage and direct route visits | Denied; no sensitive content |
| SEC-02 | Ordinary user invokes admin invite/grant/deactivate function | Denied; no side effects |
| SEC-03 | Revoked strategist or inactive user reuses live token | Subsequent scoped calls denied; caches cleared on signout; signed-link TTL risk documented |
| SEC-04 | User changes email/brand IDs in REST/RPC/query | No cross-scope data including joins, counts or search |
| SEC-05 | Direct PATCH stage, insert approval, edit/delete history | Denied; protected fields unchanged |
| SEC-06 | Same designer/approver and actual submitter after reassignment | Assignment/review rejected; no bypass via multiple roles |
| SEC-07 | Missing prerequisite, outdated submission, missing/inactive next assignee | No forward progress; informative safe error |
| SEC-08 | Two simultaneous actions, duplicate request ID, stale version | One canonical mutation/event; matching retry safe; mismatch rejected |
| SEC-09 | Force failure after workflow update before event | Entire transaction rolls back |
| SEC-10 | Unauthorized file read/list/upload/delete; path tampering | Denied; private objects; no unrelated metadata |
| SEC-11 | Oversize/disallowed file, HTML/script and invalid external links | Rejected or safely handled; no executable rendering |
| SEC-12 | Malicious form input, malformed payload, SQL-like text | Validated; parameterized; no XSS/SQL injection or leaked internal errors |
| SEC-13 | Scan JS bundle, Git diff and logs; HTTPS/CORS/CSP config | No secret or service role values; approved transport/config |
| SEC-14 | Privileged admin action without MFA; last-admin removal | Denied; controlled recovery documented |
| SEC-15 | Account switching / logout, browser back/cache | No previous user's protected data visible |
| SEC-16 | Archived workflow/upload mutation and unauthorized archive list, detail, history, attachment access or restore | Denied; history preserved. Verify approved archive/restore behavior under D03. |
| REC-01 | Restore encrypted DB export and separately backed-up files into isolated target | Counts, sampled data, file integrity, login/access, workflow checks verified; actual RPO/RTO recorded |

## Execution
- SQL/pgTAP or equivalent: schema constraints, grants/RLS, RPC behavior. Test real authenticated role/JWT contexts; integration HTTP tests supplement SQL tests.
- Vitest: pure formatting/validation and UI state helpers, no substitute for database checks. Playwright: role-based login and core happy/revision paths, error/empty/loading states, keyboard access.
- CI: npm ci, lint, typecheck, unit tests, build, database checks, E2E on isolated environment; run after PR and before release. Capture tool versions, commit and actual output.
- UAT: ask JH Studios representatives to run account setup, brand/brief, per-email assignment, rejection/approval, client hold, build/check/deployment, search/files/history; use synthetic or expressly approved data. Collect task result, issue, severity, stakeholder confirmation. Do not assert completion without evidence.

## Report format (create docs/TEST_REPORT.md during Sprint 5)
Record date, commit, environment, tester, command, test ID, expected/actual, pass/fail/blocked/not run, evidence path and defect ID. Include counts, outstanding bugs, retest results, UAT approval and limitations. No invented metrics. Severity: critical = access bypass/data exposure/corruption/illegal stage or lost history; high = essential story unavailable or serious auth/recovery defect; medium/low = nonblocking usability or minor issue after stakeholder review.

## Release gate
All in-scope AC and mandatory SEC tests pass; no critical/high open defects; decisions affecting scope approved; production configuration/SMTP/MFA verified; backup and restore drill successful; agreed recovery targets met; stakeholder UAT and explicit production authorization recorded. If unmet, retain safe synthetic staging and list blockers. Never waive security for deadline.
