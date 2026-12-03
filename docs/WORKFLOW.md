# Workflow — Email production state machine

Baseline: Agile plan pp. 2–3, 11–13. The BPMD and activity/sequence diagrams corroborate the Check correction loop and client hold. The detailed action contract below remains proposed. Resolve D04, D06–D08 in REQUIREMENTS before enabling dependent actions. Every email starts at Brief. The UI shows the current stage, status, deadline and next responsible user; the backend enforces transitions.

## Transition table
| Current stage/status | Action | Authorized actor | Prerequisite / outcome | Next stage/status |
|---|---|---|---|---|
| brief/draft | start_copy | Managing strategist | Valid brief; active assigned copywriter | copywriting/in_progress |
| copywriting/in_progress or revision_requested | submit_copy | Assigned copywriter | Valid new copy submission | copy_approval/awaiting_review |
| copy_approval/awaiting_review | request_copy_revision | Managing strategist | Latest copy; deny self-review pending D07; record revision feedback | copywriting/revision_requested |
| copy_approval/awaiting_review | approve_copy | Managing strategist | Latest copy; deny self-review pending D07; active designer assigned | design/in_progress |
| design/in_progress or revision_requested | submit_design | Assigned designer | Latest effective copy approval; valid new design; active distinct design approver | design_approval/awaiting_review |
| design_approval/awaiting_review | request_design_revision | Assigned design approver | Latest design; approver differs from designer and submitter; feedback recorded | design/revision_requested |
| design_approval/awaiting_review | approve_design | Assigned design approver | Latest design; same separation rule | client_approval/pending |
| client_approval/pending or on_hold | record_client_pending | Managing strategist | Record pending/feedback status; no approval | client_approval/on_hold |
| client_approval/pending or on_hold | record_client_revision | Managing strategist | Record external revision request; no Build | client_approval/on_hold |
| client_approval/pending or on_hold | record_client_approval | Managing strategist | Current internally approved design and active builder. A recorded revision request blocks approval until D06 defines how it clears. | build/in_progress |
| build/in_progress or revision_requested | complete_build | Assigned builder | Valid effective client approval; build recorded complete; eligible Check actor under D04 | check/awaiting_review |
| check/awaiting_review | fail_check | Approved checker (D04) | Record check result and correction notes | build/revision_requested |
| check/awaiting_review | pass_check | Approved checker (D04) | Record passing check | deployment/pending |
| deployment/pending | record_deployment_pending | Assigned builder | Build checked; record pending result | deployment/pending |
| deployment/pending | record_deployed | Assigned builder | Build checked; confirm external deployment | deployment/deployed |

No other combinations/actions are allowed. Terminal deployed has no normal forward transition. Archive is separate (D03). A missing next assignee blocks the forward action with a clear error; strategist assigns then retries. An active design approver must be assigned before design submission. Revisions are new submissions, never edits of reviewed versions. Distinguish ordinary client pending from an outstanding revision request using client-decision history for the current design. An ordinary pending update must preserve any outstanding revision block. Resolve D06 before approving or reworking a design with an outstanding client revision. Never record approval of obsolete work.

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
| Check | Approved checker records result |
| Deployment | Builder records external deployment or pending; deployed has no pending action |

Automatic handoff means an accepted transition makes the task actionable for the next user in the scoped dashboard immediately and records the event. Agile US-14 allows making work available to the next assignee and requires a history entry. The draft satisfies this through the scoped queue. Display waiting/pending work distinctly from work requiring the user's action. Do not invent extra stages.

## Transaction contract
1. Validate auth context; derive actor from authenticated identity, verify active profile and current access. Lock the target email row and read current stage/version and assignment state.
2. Check scope, action/actor, current valid state, expected version, required current evidence and next assignee. Reject archived or unauthorized items; no arbitrary status update.
3. If appropriate insert immutable submission, review or client decision. Use action-specific typed payload validation, record revision/check feedback, and prevent review of old submissions. Record external outcome as user assertion, not verified API result.
4. Update stage/status/version and insert event with actor, old/new state, action, evidence identifiers and next responsible user. Commit as one transaction; rollback on failure. Validate replay identity, live authorization, action and payload fingerprint before applying the stale-version check to a new request. A matching replay returns its prior receipt without a second event. Stale new requests fail safely.
5. Return canonical new state; UI refreshes scoped list/detail and displays confirmation. Audit entries chronological with deterministic ordering; users cannot alter them.

## Assignment and brief changes
Managing strategist can set future duties; changes are audited, use the same lock/version contract and must not create designer/approver conflict. Restrict reassigning or editing material already submitted/approved until D08 defines safe invalidation rules. Never allow new approver to be the actual submitter even after reassignment. Missing/deactivated assignee blocks progress; strategist can resolve under approved reassignment policy. No hidden admin bypass.

## Test paths
Happy path from Brief to Deployed; copy rejection/resubmit; design rejection/resubmit; ordinary client pending then approval; client revision remains blocked pending D06; failed check/correct/recheck; pending deployment retry; stale review, missing next assignee, self-approval, revoked strategist, unrelated user, duplicate request and racing updates. Link AC-08–AC-15 and SEC tests in TESTING.
