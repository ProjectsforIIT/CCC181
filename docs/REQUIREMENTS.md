# Requirements — JH Studios

**Sprint 0 source review (3 Dec 2026).** The supplied `Agile.docx (1).pdf` is the functional baseline (pp. 1–3 scope, pp. 7–9 stories, pp. 9–14 acceptance criteria, pp. 15–22 priorities, pp. 23–25 first sprint and team). The 20 stories remain the proposed seven-day MVP scope, with the original priorities recorded below. FR and AC labels come from the requirements mappings.

## Source reconciliation

| Topic | Evidence reviewed | Draft contract and open decision |
|---|---|---|
| System access and assignment scope | Agile pp. 1, 3, 7–8, 10–11 limit Admin grants to Strategist access and put production duties on each email. The BPMD adds global production-role grants and brand-level assignments. The ERD pp. 1, 4–5 and Class Diagram pp. 1, 4–5 carry those changes as expanded FR-02 and FR-21/AC-21. The Activity and Sequence mappings (p. 3), System Architecture mapping (p. 3), Collaboration Diagram and Use Case Diagram depict task-level responsibilities. | Keep Agile per-email authority and the Designer/Design Approver separation. Global production grants and brand-team assignments are outside the draft MVP pending an explicit scope decision under D05. |
| Check and client feedback | Agile pp. 2–3, 12–13 require client approval before Build and completion before Check. Collaboration, Use Case, BPMD, Activity and Sequence diagrams depict Builder performing Check. BPMD, Activity and Sequence show the failure/correction loop and a client hold until approval. ERD (p. 5) and Class Diagram (p. 5) flag Check ownership for confirmation. | D04 confirms Builder or independent review and Check evidence. D06 confirms what clears a client revision and whether changed work needs fresh internal approvals. |
| Handoff and notification | Agile p. 13 allows notifying the next assignee **or** making the task available and requires a history entry. Collaboration depicts dashboard alerts; ERD p. 5 models notification records. | The draft uses the next assignee's actionable dashboard queue and protected history for US-14. |
| Campaign, Manager and archive | Agile pp. 9, 14 use Campaign and Manager. The System Architecture mapping (p. 3) flags both terms. The Use Case Diagram and screen flow SCR-12 show a Strategist reference view. | Keep the brand → flow → email hierarchy. D01–D03 confirm search vocabulary, managerial scope and how records become archived or restored. |
| UI and hosting | Agile pp. 3, 23–24 propose Vercel and a three-week first sprint. Collaboration depicts Vercel with Next.js/Node. Screen flow SCR-04 sketches an initial password. | The Sprint 0 brief specifies React/Vite, Supabase, Cloudflare Pages and invite-only onboarding as the target. Use the screen flow as a UI reference. D09 governs the repository layout, cutover, release scope and account recovery. |

## Problem and scope
Manual handoffs across brands and emails cause delays, unclear responsibility and risk of work advancing without approval. The app centralizes work, approvals, revisions, deadlines, attachments and chronological history. Staff are Admin, Strategist and users assigned as Copywriter, Designer, Design Approver or Builder **per email**. One person may have different duties on different emails. Admin grants/removes strategist access, not global production roles.

The confirmed delivery model is a one-time software sale with development, testing, deployment, and operational handover. Production must remain operable independently of developer devices, personal accounts, and availability. Company ownership of production infrastructure, data, billing, and administrative access is the proposed implementation of that requirement. Supabase will remain on Free. Other provider and service costs, account assignments, source ownership and licensing, and warranty terms remain subject to D09 and the sale agreement. See the [deployment and handover plan](DEPLOYMENT.md).

## Functional catalogue
| US / FR / AC | User need / required behavior | Acceptance criteria (summary) | Agile priority | Sprint |
|---|---|---|---|---|
| 01 | Admin creates staff accounts | Valid account created, confirmation shown, employee can log in | High | 1 |
| 02 | Admin grants/removes strategist access | Permission persists; granted user gains functions, revoked user loses them | High | 1 |
| 03 | User logs in and views relevant dashboard | Valid login succeeds; invalid rejected; only relevant tasks/info shown | High | 1, 4 |
| 04 | Strategist manages brands | Valid brand saved, listed and opens associated work | High | 2 |
| 05 | Strategist creates flows and individual emails | Correct parent relationships saved and shown | Medium | 2 |
| 06 | Strategist creates/edits brief | Brief saved and visible to assigned users; valid updates persist | Medium | 2 |
| 07 | Strategist assigns per-email duties | Assignment saved; appears on dashboard; designer/approver conflict denied | High | 2 |
| 08 | Copywriter submits copy; strategist reviews | Submission available; approve or request revisions; resubmission reviewed again | High | 3 |
| 09 | Designer submits design; assigned approver reviews | Requires approved copy; approval/revision supported; self-approval denied | High | 3 |
| 10 | System controls transitions | Missing prerequisite blocks; valid action advances; history recorded | High | 3 |
| 11 | Strategist records external client decision | Approval or revision status saved and confirmed; Build blocked until approval | High | 3 |
| 12 | Builder records completed build | Assigned details/status shown; completion saved/confirmed; Check enabled | High | 3 |
| 13 | Assigned user sees stage, status, deadline, next action | Relevant details and next required action visible | High | 3, 4 |
| 14 | Automatic handoff | Next stage/assignee becomes actionable after approval; history recorded | High | 3 |
| 15 | Builder records deployment | Ready task accepts Deployed or Pending; result saved and displayed | High | 3 |
| 16 | Assigned user attaches files | Uploaded file linked, listed, accessible to authorized users; confirmation shown | High | 4 |
| 17 | User filters by status/stage | Correct matching scoped tasks; clearing/changing refreshes results | Low | 4 |
| 18 | User searches campaign/task name | Matching scoped results or no-results state; selection opens details | Low | 4 |
| 19 | Assigned user views history | Previous changes and activities displayed chronologically | Low | 4 |
| 20 | Manager views completed/archived work | Authorized managerial user sees records and opens details/history | Low | 4 (D01/D03) |

## MVP and deferred scope

US-01–US-20 are the planned MVP. The Low ratings for US-17–US-20 are the original Agile priorities. Any delivery deferral needs a recorded scope decision. The draft defers expanded BPMD role grants and brand-level teams (FR-21/AC-21) pending D05. US-20 covers viewing and opening completed or archived work. Archive and restore mutations are proposed under D03.

## Workflow baseline
Brief → Copywriting → Copy Approval → Design → Design Approval → Client Approval → Build → Check → Deployment. Copy and design rejection return to corresponding author for revision and fresh review. Client approval is recorded by strategist; external communication is not integrated. Builder performs Klaviyo work externally and records outcomes. See WORKFLOW for proposed detailed state contract.

## Proposed quality requirements (review before implementation)
| ID | Requirement | Verification |
|---|---|---|
| NFR-P01 | HTTPS, protected credentials and server-enforced least privilege | HTTPS/config checks, bundle secret scan, role tests |
| NFR-P02 | Atomic workflow, handoff and history | Forced rollback and competing request tests |
| NFR-P03 | Persistent, scoped private attachments | Authorized upload/read, unauthorized denial, redeploy check |
| NFR-P04 | Recover database and attachments | Restore drill; measure against agreed RPO/RTO |
| NFR-P05 | Usable keyboard-accessible desktop interface, meaningful errors | Keyboard/focus/label tests and UAT |
| NFR-P06 | Secure invite-only auth, admin MFA, account deactivation | Auth/privileged operation tests |
No numerical availability, load, response-time or recovery target is treated as client-approved. Agree practical targets before production.

## Decision register

All entries are open. Owners below are proposed accountable roles pending team confirmation. A/B/C refer to the workstreams in [TASKS](TASKS.md#team-ownership).
| ID | Decision and proposed disposition | Proposed owner / approver | Work gated |
|---|---|---|---|
| D01 | Confirm who fulfills US-20 Manager. Propose Strategist within managed brands. | C / JH Studios product owner | T10 managerial visibility |
| D02 | Confirm whether Campaign in US-18 means flow. Propose scoped flow and email title search. | B / product owner | T09 search semantics |
| D03 | Confirm archive eligibility, visibility and restore. Propose scoped Strategist, deployed records only, preserved history. | A / product owner | T10 archive schema and lifecycle |
| D04 | Confirm diagram-backed Builder as Check actor or require independent review. Confirm result evidence. The diagram-backed failure path returns to Build. | C / workflow owner | T06–T07 Check, Deployment and handoff |
| D05 | Confirm strategist brand visibility, transfer and directory eligibility. Explicitly accept or defer BPMD expanded FR-02 and FR-21/AC-21. Draft uses Agile grants/duties, one managing Strategist per brand and a minimal staff directory. | A / product owner | T02 if system grants expand; T03–T10 resource scope |
| D06 | Confirm client revision and later approval rules. BPMD and activity/sequence mappings keep work on hold and block Build. Determine whether approval of the same design may clear a revision request, or whether internal rework and fresh approvals are required. | C / workflow owner | T06 post-revision approval and rework |
| D07 | Confirm required brief and evidence fields, due-date rules, assignment timing, compatible duties, and whether a Strategist who wrote copy can review it. Propose title and brief, optional deadline, evidence appropriate to each action, next active assignee on forward steps, and deny copy self-review pending confirmation. | C / workflow owner | T04–T07 validation, assignment and review rules |
| D08 | Confirm reassignment eligibility (including inactive assignees), access to prior work, and post-approval changes. Propose audited reassignment and restrict material changes until authority and invalidation rules are agreed. | A / workflow owner | T04–T07 reassignment and approval validity |
| D09 | **Open.** Confirm local Docker development and separate hosted synthetic staging, company-owned managed production, and legacy Express coexistence, staff/data cutover, and release scope. Approve hosting ownership and billing within the Supabase Free constraint, production Admin provisioning and SMTP, deployment and handover, asset retention, backup, recovery targets and rollback authority. The one-time sale and operational independence are confirmed requirements. Specific ownership and commercial arrangements await approval. | C / product and operational owners | T01–T02 foundation placement and identity transition, T08 attachment policies, T12 release and recovery |

### Approval checklist
- Review the source reconciliation and agree whether to retain the Agile scope or approve the BPMD access and brand-team additions.
- Confirm the foundation layout for the requested stack, the approach to the existing app and data, the schedule, workstream owners and the single migration owner. Resolve the relevant foundation decisions before dependent Sprint 1 work.
- Review the proposed [schema](DATABASE.md), [workflow](WORKFLOW.md), [permission matrix](PERMISSIONS.md) and [acceptance tests](TESTING.md). Resolve or explicitly exclude any blocked scope with the product owner.
- Record each decision ID, approved choice, named approver, date, affected work and verification. The user approved I1–I3 and part of D09 on 3 December 2026, covering unchanged legacy coexistence and disposable hosted synthetic testing subject to Free capacity. The [Migration 1 decision record](IDENTITY_MIGRATION_1.md#decision-record) lists the scope and verification gate. Other D09 items and D05, D07, and D08 remain open.


## Outside documented application boundary
No client login, direct Klaviyo API, automated external approval retrieval, Slack/Notion integration, external SMS/email workflow alerts or email design editor. In-app handoffs are required. Login/invitation/recovery email is infrastructure, not a workflow notification feature. No migration of real client records or retirement of current tools before stakeholder approval.
