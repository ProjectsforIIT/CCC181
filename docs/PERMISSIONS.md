# Permissions — RBAC + Row Level Security

**Baseline:** Admin and Strategist are system access roles; Copywriter, Designer, Design Approver and Builder are per-email assignments. D05 and draft-duty D08 are approved for Sprint 2. D01–D03 and the D09 attachment subdecision are approved for Sprint 4. Agile US-02/US-07 govern the implemented scope. Expanded BPMD FR-02 and FR-21/AC-21 are outside the approved Sprint 2 scope.

## Matrix
A = Admin; S = managing Strategist for the target brand; C = assigned Copywriter; D = assigned Designer; P = assigned Design Approver; B = assigned Builder. All must have active staff profile and valid session. A user holding more than one eligible role is subject to all separation-of-duty rules; no generic admin override.

| Operation | A | S | C | D | P | B |
|---|---|---|---|---|---|---|
| Own account/session and relevant dashboard | Yes | Yes | Yes | Yes | Yes | Yes |
| Invite/create/deactivate staff | Yes | No | No | No | No | No |
| Grant/remove strategist access | Yes | No | No | No | No | No |
| List minimal active staff for assignment | No* | Yes | No | No | No | No |
| Create/manage brand, flow, email, brief | No* | Yes | No | No | No | No |
| Set per-email assignments | No* | Yes | No | No | No | No |
| Read scoped active email, brief, stages, evidence/history/files | No* | Yes | Yes | Yes | Yes | Yes |
| Submit copy/revision at Copywriting | No* | No* | Yes | No | No | No |
| Review copy at Copy Approval | No* | Yes (D07) | No | No | No | No |
| Submit design/revision at Design | No* | No* | No | Yes | No | No |
| Review design at Design Approval | No* | No* | No | No | Yes** | No |
| Record client decision | No* | Yes | No | No | No | No |
| Complete build / record deployment | No* | No* | No | No | No | Yes |
| Record build Check | No* | Yes, with distinct Builder | No | No | No | No |
| Upload scoped attachments | No* | Yes | Yes | Yes | Yes | Yes |
| Search/filter scoped work | No* | Yes | Yes | Yes | Yes | Yes |
| View completed/archived managerial list; archive/restore | No* | Yes, within managed brands | No | No | No | No |
| Edit/delete audit or approval history directly | No | No | No | No | No | No |

* May act only with separately authorized role or per-email duty. ** Never same person as designer or reviewed design submitter. Completed, unarchived work retains its ordinary email scope. Archived reads and restore are limited to the managing Strategist. Deny workflow changes on archived records. Deny attachment uploads on deployed and archived records. D04 assigns Check to the managing Strategist. The backend fails closed for overlapping Strategist and Builder identities pending a dual-role policy. D07 denies copy self-review.

## Policy semantics
- Anonymous users: no application data, no file listing/read, no protected RPC execution. Deny by default on each table; grant only required privileges.
- `is_active()` uses live profiles; `has_system_role(role)` uses live role grants. `manages_brand(brand_id)` requires active strategist and approved ownership rule. For unarchived emails, `can_read_email(email_id)` checks management scope or active assignment to the target email. Archived reads require live managing Strategist scope. `has_duty(email_id,duty)` requires exact current assignment and active profile. Names proposed; derive identity via auth.uid(), not caller input.
- Brands/flows: the managing Strategist reads the parent tables. Current assignees get IDs and names through the scoped parent-context RPC and see their own assignment rows. Email scope is checked at request time. The assignment directory requires a managed email and returns active staff UUIDs and display names. Account administration retains its separate directory. [Sprint 2 API contract](SPRINT_2_BACKEND_CONTRACT.md)
- Writes: deny direct writes to workflow/status/version, approvals, client decisions, event log, assignment, roles and active flags. Use authorized RPCs with live checks and locks. Secure definer helpers against RLS recursion and privilege leakage. No permissive policy that accidentally ORs open access.
- Privileged account functions: verify token, active admin, MFA assurance; validate input; server-side Auth Admin API only; audit account management without secrets. Prevent last active administrator removal; use controlled bootstrap. Handle partial invite/profile failures with retry/reconciliation. Revocation blocks subsequent DB/API/storage requests even with a previously issued token; revoke sessions when supported, clear client state. Document already-issued signed link expiry risk.
- Migration 2 adds a restrictive live-session policy to the Migration 1 own-profile read. The own-role RPC returns only current role names for the active caller with a live session. Invitation, account and audit records stay private. The Edge Function verifies identity and AAL2, and service-only RPCs recheck the current Admin grant and verified provider session inside the transaction. Only the database owner can invoke the private Admin appointment and recovery procedure. [I4/I5 lifecycle and operator contract](MIGRATION_2_IDENTITY_LIFECYCLE.md)
- Storage: finalized files use a private, service-only bucket. Authenticated download requests are reauthorized against live email scope on each request. Only managing Strategists and active current assignees can upload to non-deployed, non-archived emails. The trusted function validates file size and type before reserving a generated UUID path. Raw bucket access, client signing, overwrite and ordinary deletion are denied. Protected cleanup removes only abandoned objects after 24 hours. [Attachment contract](SPRINT_4_BACKEND_CONTRACT.md)
- Use HTTPS, restrictive CORS for Edge Functions, CSP and security headers, no secret values in VITE variables. Validate inputs on server and client; client validation never substitutes for DB checks.

## Review checklist
- Test each protected operation as unauthenticated, active correct role, active wrong role, different email/brand, revoked role, disabled profile and stale session. Include a multi-role Strategist reviewing their own copy (D07) and checks against decisions with outstanding client revisions (D06). Test direct REST/RPC and Storage, not only buttons.
- Verify assignments cannot be created globally or per brand and conflicting designer/approver assignment is blocked even under concurrency.
- Confirm no access leaks through joins, views, search, counts, error messages, file paths, cached data or signed links. Ensure account administration never grants content access implicitly.
- Only approve production after SEC tests pass and unresolved scope decisions are signed off.
