# Workflow — Email production state machine

Baseline: Agile plan pp. 2–3, 11–13. The BPMD and activity/sequence diagrams corroborate the Check correction loop and client hold. The stakeholder approved D04 and D06–D08 for Sprint 3. The managing Strategist performs Check. When that Strategist is also the Builder, the transition into Build fails closed until a distinct Builder is assigned. Whether dual-role Check should ever be permitted remains open. Every email starts at Brief. The UI shows the current stage, status, deadline and next responsible user; the backend enforces transitions.

## Transition table
| Current stage/status | Action | Authorized actor | Prerequisite / outcome | Next stage/status |
|---|---|---|---|---|
| brief/draft | start_copy | Managing strategist | Valid brief; active assigned copywriter | copywriting/in_progress |
| copywriting/in_progress or revision_requested | submit_copy | Assigned copywriter | Valid new copy submission | copy_approval/awaiting_review |
| copy_approval/awaiting_review | request_copy_revision | Managing strategist | Latest copy; deny self-review; record revision feedback | copywriting/revision_requested |
| copy_approval/awaiting_review | approve_copy | Managing strategist | Latest copy; deny self-review; active designer assigned | design/in_progress |
| design/in_progress or revision_requested | submit_design | Assigned designer | Latest effective copy approval; valid new design; active distinct design approver | design_approval/awaiting_review |
| design_approval/awaiting_review | request_design_revision | Assigned design approver | Latest design; approver differs from designer and submitter; feedback recorded | design/revision_requested |
| design_approval/awaiting_review | approve_design | Assigned design approver | Latest design; same separation rule | client_approval/pending |
| client_approval/pending or on_hold | record_client_pending | Managing strategist | Record pending/feedback status; no approval | client_approval/on_hold |
| client_approval/pending or on_hold | record_client_revision | Managing strategist | Record required feedback and return to design for fresh submission and approvals | design/revision_requested |
| client_approval/pending or on_hold | record_client_approval | Managing strategist | Current internally approved design and active builder. Client revision requires a new design submission and fresh internal review before this state is reachable. | build/in_progress |
| build/in_progress or revision_requested | complete_build | Assigned builder | Valid effective client approval; build recorded complete; active managing Strategist distinct from the Builder | check/awaiting_review |
| check/awaiting_review | fail_check | Managing Strategist | Record check result and correction notes | build/revision_requested |
| check/awaiting_review | pass_check | Managing Strategist | Explicitly confirm passing Check | deployment/pending |
| deployment/pending | record_deployment_pending | Assigned builder | Build checked; record pending result | deployment/pending |
| deployment/pending | record_deployed | Assigned builder | Build checked; confirm external deployment | deployment/deployed |

No other combinations/actions are allowed. Terminal deployed has no normal forward transition. Archive is separate (D03). A missing next assignee blocks the forward action with a clear error; strategist assigns then retries. An active design approver must be assigned before design submission. Revisions are new submissions, never edits of reviewed versions. Distinguish ordinary client pending from an outstanding revision request using client-decision history for the current design. An ordinary pending update must preserve any outstanding revision block. After client revision, require fresh design evidence, internal approval and client approval. Never record approval of obsolete work.

The action name is the proposed audit event name for every row, including same-state actions. Eligibility uses live scope and the stated assignment. Transitions into Check depend on an approved D04 actor and a resolvable next responsibility.

## Next action / handoff
| Stage | Responsible actor / next action |
|---|---|
| Brief | Strategist prepares brief/assignments, starts copy |
| Copywriting | Copywriter submits/revises copy |
| Copy Approval | Strategist reviews current copy |
| Design | Designer submits/revises design |
| Design Approval | Assigned design approver reviews design |
| Client Approval | Strategist obtains and records external decision |
| Build | Builder creates/corrects email in Klaviyo and records completion |
| Check | Managing Strategist records result |
| Deployment | Builder records external deployment or pending; deployed has no pending action |

Automatic handoff means an accepted transition makes the task actionable for the next user in the scoped dashboard immediately and records the event. Agile US-14 allows making work available to the next assignee and requires a history entry. The draft satisfies this through the scoped queue. Display waiting/pending work distinctly from work requiring the user's action. Do not invent extra stages.

## Transaction contract
1. Derive the actor from authenticated identity. Validate the action and payload shape, lock the target email row, and verify live account, scope and actor authorization against the locked record and current assignments.
2. Look up the request ID before checking the current stage and version. A replay with the same actor, action, and fingerprint returns the original receipt only with live authorization. Reject mismatches and create no duplicate event.
3. For a new request, reject archived records, invalid stage/action pairs, stale versions, obsolete evidence and missing prerequisites or next assignees. Insert any immutable submission, review, client decision or outcome evidence required by the action. External outcomes record a user's assertion.
4. Update stage, status and version and insert the protected event with actor, old/new state, action, evidence identifiers and next responsible user. Commit together and roll back on failure.
5. Return canonical state for new mutations. The UI refetches current scoped state after new mutations and replays. Order audit entries deterministically and prohibit client edits.

## Assignment and brief changes
Managing strategist can set future duties; changes are audited, use the same lock/version contract and must not create designer/approver conflict. Restrict reassigning or editing material already submitted/approved under D08. Never allow new approver to be the actual submitter even after reassignment. Missing/deactivated assignee blocks progress; strategist can resolve under approved reassignment policy. No hidden admin bypass.

## Test paths
Happy path from Brief to Deployed; copy rejection/resubmit; design rejection/resubmit; ordinary client pending then approval; client revision requires fresh design and approvals; failed check/correct/recheck; pending deployment retry; stale review, missing next assignee, self-approval, revoked strategist, unrelated user, duplicate request and racing updates. Link AC-08–AC-15 and SEC tests in TESTING.
