# Sprint 2 decisions and dependencies

The project stakeholder approved conditional Sprint 1 development acceptance and the D05, D07 and D08 choices below in the Sprint 2 implementation authorization on 4 December 2026. T03 depends on D05. T04 follows T03 and uses D07 and D08. Agent 1 owns canonical migrations. [Handoff](HANDOFF.md#conditional-sprint-1-development-acceptance) · [Task plan](TASKS.md) · [Decision register](REQUIREMENTS.md#decision-register)

## D05 — Brand scope

**Approved.** One managing Strategist per brand and production duties assigned per email. Current assignees receive necessary parent context.

- **Options.** Retain the Agile model with one managing Strategist per brand and per-email production duties, or adopt the expanded BPMD model with brand teams and global production-role grants. Brand transfer can be deferred or exposed as a separately authorized, audited action with explicit old-owner access rules.
- **Recommendation for the product owner.** Retain the Agile model and defer expanded FR-02, FR-21/AC-21 and brand transfer. Strategists manage their own brands. An active assignee can read their assigned email and the parent context needed for that work. Limit the assignment directory to the managing Strategist and expose only the fields needed to select active, eligible staff. The implementation uses the existing database draft: expose only UUID and display name of active staff to the managing Strategist for the email. Production duties have no separate global eligibility grant. Keep Admin system-role management within its existing scope.
- **Schema dependency.** T03 needs the brand-to-profile ownership FK, the brand → flow → email FK chain, indexes for ownership and parent lookups, and matching RLS. T04 adds assignment-derived access and a scoped directory interface. The expanded model would require membership/grant structures and a different permission model. Test separate brands and users, including direct reads of sibling emails and attempts to access the directory without authority. [US-02, US-04, US-05 and US-07](REQUIREMENTS.md) · [Database](DATABASE.md) · [Permissions](PERMISSIONS.md)

## D07 — Validation and assignment rules

**Approved.** Flexible drafts, strict handoff validation and optional deadlines.

- **Options.** Allow drafts and validate readiness at each relevant handoff, or require a complete brief, deadline and all duties up front. Where the managing Strategist authored copy, either explicitly permit self-review or require a different authorized reviewer under an approved workflow.
- **Recommendation for the workflow owner.** Allow drafts, require a nonblank title and brief before the first handoff, keep the deadline optional, and treat overdue as a display state. At each forward handoff require the applicable evidence and an active, eligible next assignee. Require different Designer and Design Approver identities. Deny copy self-review and leave that handoff blocked until an authorized alternative is approved. Treat missing title and brief as valid draft state and reject whitespace-only values. The internal first-handoff prerequisite requires both and an active Copywriter. Store finite deadlines as timestamptz. The existing designer/approver rule is the only defined incompatible duty combination. Action-specific evidence and alternative copy reviewers remain for workflow approval.
- **Schema dependency.** T04 needs brief readiness rules, nullable `deadline_at`, one current assignment per email and duty, profile references, and transactional checks for scope, active status and incompatible duties. T05–T07 need action-specific evidence validation, recorded authorship and next-assignee checks. Test missing prerequisites, duplicate duties, inactive assignees and self-review through backend operations. [US-06–10, US-13 and US-14](REQUIREMENTS.md) · [Database](DATABASE.md) · [Workflow](WORKFLOW.md)

## D08 — Reassignment

**Approved.** Audit future-duty replacements, revoke access derived solely from the previous assignment at commit, preserve authorship, and defer changes affecting submitted or approved work.

- **Options.** Allow audited changes to future duties only, or add material reassignment with explicit rules for invalidation, resubmission and prior contributor access.
- **Recommendation for the workflow owner.** Let the managing Strategist replace a future-duty assignee, including an inactive assignee, with an active eligible staff member. Revoke visibility derived solely from the old assignment when the change commits. Preserve recorded authorship and history. Block changes to submitted or approved work that would alter its review or validity until invalidation and re-review rules are approved. The original design submitter must remain ineligible to review their own submission. Sprint 2 supports only brief/draft emails, so all editable assignments are future duties. Retained access requires an independent current assignment or management grant. Future-stage cutoffs and invalidation rules remain deferred.
- **Schema dependency.** T04 needs an assignment mutation that shares the email lock and version, records the actor and old/new assignees atomically, and drives RLS from current assignments. T05–T07 need immutable submission authorship and review references. Test concurrent reassignment, immediate old-assignee denial with an existing token, and rejection of stale changes and reassignment that enables self-review. [US-07, US-09, US-14 and US-19](REQUIREMENTS.md) · [Database](DATABASE.md) · [Workflow](WORKFLOW.md#assignment-and-brief-changes)

The [frontend contract](SPRINT_2_BACKEND_CONTRACT.md) documents API behavior and validation boundaries. Record separate approval for any expansion.
