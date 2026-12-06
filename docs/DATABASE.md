# Database design — PostgreSQL / Supabase

**Status:** Sprint 1 identity and Sprint 2 draft work have canonical SQL. This document also describes proposed later-stage tables and fields. See the [Sprint 2 contract](SPRINT_2_BACKEND_CONTRACT.md) for the implemented public interface. Auth passwords live only in Supabase Auth; do not implement a password_hash column in application tables.

The ERD and Class Diagram support the brand → flow → email hierarchy, versioned evidence and read-only history. The draft uses Supabase Auth for credentials, structured workflow events for Check and deployment attempts, and the actionable queue for handoffs. The ERD's brand-team and global production-role additions are subject to D05. See [source reconciliation](REQUIREMENTS.md#source-reconciliation).

## Existing schema boundary
The checkout's `backend/schema.sql` defines the legacy `public.users` table. This proposal starts with Supabase Auth UUIDs and live profile/role records. D09 covers coexistence, authorized identity/data mapping and recovery before cutover. Do not apply these proposed migrations to the existing database. The proposed target separates Docker-based local replay and synthetic fixtures, hosted synthetic staging, and dedicated company-controlled production. Use the same canonical migration sequence in each approved environment. Keep synthetic seeds separate from production migrations and confirm the production database version and migration history before rollout.

## Tables
UUID PKs unless stated, UTC `timestamptz` for timestamps. All FKs indexed as needed. `created_at` defaults to now(); mutable rows also track `updated_at`. `NOT NULL` unless noted. Business records use restrictive delete behavior; no destructive cascade of production history.

| Table | Columns (besides common timestamps) | Key rules |
|---|---|---|
| profiles | id PK/FK auth.users, display_name text, active bool | No client writes to active; preserve former users for attribution |
| system_roles | user_id FK profiles, role enum admin/strategist, granted_by FK profiles | PK(user_id,role); admin grant bootstrap protected; only admin changes strategist grant |
| brands | id, name text, strategist_id FK profiles, description text nullable, version bigint | One managing Strategist per D05; trim nonempty name |
| email_flows | id, brand_id FK brands, name text, description text nullable, version bigint | Parent immutable in the API; display names may repeat and UUID identifies the flow |
| emails | id, flow_id FK email_flows, nullable title/brief/deadline_at, stage text, status text, version bigint | Version starts at 0. Sprint 3 adds workflow states. Sprint 4 adds archived_at and archived_by for deployed records only |
| email_assignments | email_id FK emails, duty enum copywriter/designer/design_approver/builder, user_id FK profiles, assigned_by FK profiles, assigned_at | PK(email_id,duty); enforce designer ≠ approver; active eligible user |
| submissions | id, email_id FK emails, kind enum copy/design, revision int, submitted_by FK profiles, body text nullable, external_url text nullable, submitted_at | Unique(email_id,kind,revision); immutable, versioned; validate evidence per D07 |
| reviews | id, submission_id FK submissions, reviewed_by FK profiles, decision enum approved/revision_requested, notes text nullable, reviewed_at | Unique(submission_id); immutable; review exactly latest matching submission |
| client_decisions | id, email_id FK emails, design_submission_id FK submissions, decision enum approved/revision_requested/pending, recorded_by FK profiles, notes text nullable, evidence_url text nullable, recorded_at | Verify submission belongs to email and is approved latest design; history retained |
| workflow_events | id, email_id FK emails, actor_id FK profiles, action text, from_stage nullable, to_stage, from_status nullable, to_status, details jsonb, request_fingerprint text, email_version bigint, request_id uuid, occurred_at | Unique(email_id,email_version), unique(email_id,request_id); append-only; one event per accepted mutation of workflow version |
| email_attachments | UUID object key, email FK, uploader FK, display name, media type, byte size, creation/finalization/abandonment timestamps | Private service-only Storage, finalized scoped reads, tombstones for abandoned uploads, preserved audit and files on archive/restore |

`profiles.active` and role rows are the live access source. Profile creation triggered by authorized Auth provisioning or controlled reconciliation. Avoid collecting extra personal information. Staff directory exposed to strategists only via a minimal scoped function (ID/name of active eligible users); not a public user list. Keep optional external links as validated HTTPS URLs; agency controls access at external provider.

## Enums
Stage: `brief`, `copywriting`, `copy_approval`, `design`, `design_approval`, `client_approval`, `build`, `check`, `deployment`.
Status: `draft`, `in_progress`, `awaiting_review`, `revision_requested`, `on_hold`, `pending`, `deployed`.
Valid combinations are defined in WORKFLOW; terminal deployed remains stage deployment. `archived_at` is separate from stage/status. Deadline is not a workflow gate; overdue derived for non-deployed tasks when deadline has passed. Current responsible user derived from stage and duty / brand strategist rather than independently editable field.

## Relationships and invariants
- Brand 1:N flows; flow 1:N emails; email 1:N assignments/submissions/client decisions/events/attachments. Submission 0:1 review. Users may hold multiple duties across different emails.
- Lock parent email before assignment or workflow changes. In same transaction reject designer/approver conflict, invalid/revoked actors, stale version, missing prerequisites. Cross-row checks require a trusted function/trigger, not a naive CHECK on other rows. Add DB enforcement as defense in depth.
- Verify submitted revision is the latest; approval of an old revision never authorizes advancement. Do not mutate reviewed content. If approved content changes under an agreed rework rule, invalidate downstream effective approvals by deriving eligibility from latest valid version and log changes.
- All mutations that affect workflow, brief or assignments use the same version contract; event and change commit atomically. Compare the stored actor, action and request fingerprint (including original version and validated payload) before accepting a replay. Return the prior receipt only with live authorization. Recheck expiry and scope of any related file access separately. Reject mismatches and stale new requests. Concurrent changes produce a conflict and refresh.
- Archive retains evidence; no hard deletes in MVP. Limit metadata and event payloads to necessary fields; no credentials or sensitive file bodies in audit JSON.

## Migrations and access
A single migration owner integrates schema changes and coordinates generated TypeScript types with the frontend lead. Agent 1 is the team-confirmed sole canonical Supabase migration owner. Agent 3 retains integration and deployment coordination. See [TASKS](TASKS.md#team-ownership).

1. Enums, profiles/system roles, safe auth bootstrap and helper functions.
2. Brands, flows, emails, assignments, indexes and constraints.
3. Submissions, reviews, client decisions, workflow events, transition/assignment RPCs and grants.
4. Attachment metadata, private bucket and storage policies; scoped reads/search and archive contract after decisions.
5. Seed synthetic fixtures separately. Run SQL tests for constraints, policies and transitions.

Enable RLS at table creation, revoke unnecessary `anon`/`authenticated` grants including direct protected writes, grant explicit function execution only to intended role, and review all default grants. Use security-invoker functions where possible; privileged SECURITY DEFINER functions require pinned empty/safe search_path, schema-qualified objects, explicit live actor authorization, restricted EXECUTE and no unsafe dynamic SQL. Never use service role for ordinary reads/writes. RLS checks must also cover storage objects and views. See PERMISSIONS for policy semantics.

### Generated TypeScript types

After applying migrations to the isolated local Supabase database, generate the exposed schema types with `supabase gen types typescript --local --schema public`. Save the successful output to the app's `src/types/database.ts` and include it with the migration. Use the generated `Database` type for the Supabase client and typecheck frontend consumers. CI should compare regenerated output against the checked-in file using the same pinned CLI version.

## Indexes / recovery
Index flows.brand_id, emails.flow_id/stage/deadline_at, assignments.user_id, submissions(email_id,kind,revision), events(email_id,occurred_at,id), email_attachments.email_id and role lookup. Search scoped rows by flow/email names (D02); start with simple escaped case-insensitive query, paginate, measure before adding trigram indexes. Back up both data and file bytes, including relevant auth/config recovery procedures; restore to isolated environment before release. The proposed company operator owns the backup schedule, retention, restore authorization, and rollback decisions after handover. Agent 3 coordinates the handover drill and Agent 1 maintains the canonical migration sequence during delivery. Confirm operators and recovery targets under D09. See [deployment and handover](DEPLOYMENT.md#8-production-handover-checklist).

Sprint 4 approvals and backend contracts are recorded in [SPRINT_4_DECISIONS](SPRINT_4_DECISIONS.md) and [SPRINT_4_BACKEND_CONTRACT](SPRINT_4_BACKEND_CONTRACT.md). The attachment Edge Function serves authenticated downloads and issues no signed URLs.
