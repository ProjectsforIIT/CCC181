# Sprint 2 backend contract for frontend integration

US-04–07 are backed by two additive migrations, applied in order after the Sprint 1 identity migrations. T03 defines `brands`, `email_flows` and `emails`. T04 adds draft metadata, assignments, and private append-only draft history. Use the signed-in user's Supabase client for reads and RPCs. [Decision record](SPRINT_2_DECISIONS.md) · [Permission matrix](PERMISSIONS.md)

## Reads

| Source | Scope and fields |
|---|---|
| `brands` | Managing Strategist only. `id`, `strategist_id`, `name`, `description`, `version`, `created_at`, `updated_at`. |
| `email_flows` | Managing Strategist only. Same metadata as brands with `brand_id` in place of `strategist_id`. |
| `emails` | Managing Strategist or active current assignee. `id`, `flow_id`, nullable `title`, `brief` and `deadline_at`, `stage`, `status`, `version`, `created_at`, `updated_at`. Stage/status are always `brief`/`draft` in Sprint 2. |
| `email_assignments` | Managing Strategist sees all duties for the email. Assignees see their own rows. `email_id`, `duty`, `user_id`, `assigned_by`, `assigned_at`. |
| `email_parent_context(p_email)` | Returns an array with one row of `brand_id`, `brand_name`, `flow_id`, `flow_name` when the email is in scope. Otherwise empty. Use this for breadcrumbs on assigned emails. |
| `assignment_staff(p_email, p_after?, p_limit?)` | Managing Strategist for the supplied email only. Returns active staff `id` and `display_name` in UUID order. Default page size 50, range 1–100. Use the last ID as the exclusive `p_after` cursor. |

For table lists, filter the parent FK where relevant and paginate with stable `id` ordering and an exclusive ID cursor. Scope is evaluated on the server at each request. Treat an empty result as unavailable and evict stale cached data on a scope or session change. Do not use a missing parent row to grant broader access. Admin status alone grants no work access. The Sprint 1 account-directory interface is separate.

## Mutations

Send the desired values for the full form. Omitted optional fields default to null, including on updates. Each RPC returns one row, with the authoritative `version` for subsequent edits. A generated [public type snapshot](../src/types/database.sprint2.ts) is available from the isolated migration replay. Types describe the database shape. Grants and RLS determine effective access.

| RPC | Named parameters | Returns |
|---|---|---|
| `create_brand` | `p_name`, optional `p_description` | Brand owned by the authenticated active Strategist. |
| `update_brand` | `p_brand`, `p_expected_version`, `p_name`, optional `p_description` | Updated brand. |
| `create_email_flow` | `p_brand`, `p_name`, optional `p_description` | Flow under the supplied managed brand. |
| `update_email_flow` | `p_flow`, `p_expected_version`, `p_name`, optional `p_description` | Updated flow. |
| `create_email` | `p_flow`, optional `p_title` | Draft under the supplied managed flow. |
| `update_email_draft` | `p_email`, `p_expected_version`, optional `p_title`, `p_brief` and `p_deadline_at` | Updated draft. |
| `set_email_assignment` | `p_email`, `p_expected_version`, `p_duty`, `p_user` | Updated draft and its new version. Refetch assignments after success. |

IDs are UUID strings. Versions start at zero. Names and supplied titles/briefs must contain a non-whitespace character. Send `null` to clear optional fields and send deadlines as ISO 8601 timestamps with an explicit offset. Render deadlines in the viewer's time zone. Past deadlines are valid. Duty values are `copywriter`, `designer`, `design_approver` and `builder`. Each duty has at most one assignee. Active staff may serve in other duty combinations subject to Designer/Design Approver separation. Assignment edits and brief edits share one email version. Replacing an assignee writes the old and new IDs and actor to the same transaction as the change. The former assignee can still read the email if a separate current assignment or management grant confers scope.

Handle `42501` as unavailable or unauthorized, `PT409` as a conflict to refetch before editing again, and `23505` on assignment as a duty separation conflict. Handle `22023`, `23514`, and invalid timestamp input as validation errors. Unknown IDs and inaccessible targets use the same authorization response. Report stale conflicts to the user and avoid silently retrying mutations.

## Scope and verification

The only editable state is a draft. The internal first-handoff check requires title, brief and an active Copywriter, and is reserved for a future transactional workflow operation. Transfer, reparenting, archiving, hard deletion, changes affecting submitted/approved work, and workflow transitions have no Sprint 2 mutation interface. No frontend integration or hosted deployment is included.

The CI suite uses PostgreSQL 17 with a synthetic Auth catalog and PostgREST 16.6 with signed synthetic session claims. It runs the real RLS and RPCs over HTTP against a loopback listener and a private Unix socket. This verifies backend contracts, including existing-token revocation. It leaves provider-issued session and hosted configuration verification to separate acceptance gates. [Regression suite](../supabase/tests/sprint_2_backend.test.cjs)
