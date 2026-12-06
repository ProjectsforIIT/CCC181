# Sprint 3 workflow backend contract

On 6 December 2026 the project stakeholder approved D04, D06, D07 and D08 for Sprint 3. The [decision register](REQUIREMENTS.md#decision-register) and [transition matrix](WORKFLOW.md#transition-table) record the rules.

Call `transition_email` with `p_email`, `p_expected_version`, a new UUID `p_request_id`, and an action from the matrix. Optional `p_evidence` carries copy text, design URL, feedback or outcome notes. Send `p_evidence_version` for copy/design reviews and client decisions using the version returned by the matching submission. Pass `p_confirmed: true` for passing Check and recorded deployment. Deployment records a staff assertion.

The RPC returns an immutable event receipt, including the resulting state and version. Reuse the same request ID and payload for an uncertain retry. Refresh current state after replay. Handle `PT409` as a conflict, `42501` as unavailable or unauthorized, and `22023` as validation failure. A failed audit insert rolls back the state and version.

Read current state from `emails`, immutable evidence from `email_workflow_events`, and the live responsible user from `email_workflow_next(p_email)`. Read combined draft and workflow activity using `email_history(p_email, p_before?, p_limit?)`, in descending version order. Pass the last version as the next page cursor. The same live email scope applies to these reads.

Client revisions return to Design. A fresh design submission, internal approval and external client approval precede Build. A failed Check returns to Build and requires fresh completion and Check. The managing Strategist cannot check their own build under the conservative interim rule. Assign a distinct Builder before approving the client decision. Dual-role approval and recovery for a disabled assignee whose duty already contributed evidence remain open. A managing Strategist who authored copy cannot review it, and an alternative reviewer requires a separate policy. Existing draft changes retain their Sprint 2 contract.

[Generated public types](../src/types/database.sprint3.ts)
