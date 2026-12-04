# Permissions — RBAC + Row Level Security

**Baseline:** Admin and Strategist are system access roles; Copywriter, Designer, Design Approver and Builder are per-email assignments. The matrix below uses proposed least-privilege scope D01/D03/D04/D05/D08. Confirm these decisions before implementing access expansion. Deny unconfirmed access. Agile US-02/US-07 govern the draft. The BPMD's expanded FR-02 and brand-team FR-21/AC-21 require a separate D05 scope decision.

## Matrix
A = Admin; S = managing Strategist for the target brand; C = assigned Copywriter; D = assigned Designer; P = assigned Design Approver; B = assigned Builder. All must have active staff profile and valid session. A user holding more than one eligible role is subject to all separation-of-duty rules; no generic admin override.

| Operation | A | S | C | D | P | B |
|---|---|---|---|---|---|---|
| Own account/session and relevant dashboard | Yes | Yes | Yes | Yes | Yes | Yes |
| Invite/create/deactivate staff | Yes | No | No | No | No | No |
| Grant/remove strategist access | Yes | No | No | No | No | No |
| List minimal active staff for assignment | Yes | Yes | No | No | No | No |
| Create/manage brand, flow, email, brief | No* | Yes | No | No | No | No |
| Set per-email assignments | No* | Yes | No | No | No | No |
| Read scoped active email, brief, stages, evidence/history/files | No* | Yes | Yes | Yes | Yes | Yes |
| Submit copy/revision at Copywriting | No* | No* | Yes | No | No | No |
| Review copy at Copy Approval | No* | Yes (D07) | No | No | No | No |
| Submit design/revision at Design | No* | No* | No | Yes | No | No |
| Review design at Design Approval | No* | No* | No | No | Yes** | No |
| Record client decision | No* | Yes | No | No | No | No |
| Complete build / record deployment | No* | No* | No | No | No | Yes |
| Record build check | D04 | D04 | D04 | D04 | D04 | Proposed D04 |
| Upload scoped attachments | No* | Yes | Yes | Yes | Yes | Yes |
| Search/filter scoped work | No* | Yes | Yes | Yes | Yes | Yes |
| View completed/archived managerial list; archive/restore | No* | Proposed D01/D03 | No | No | No | No |
| Edit/delete audit or approval history directly | No | No | No | No | No | No |

* May act only with separately authorized role or per-email duty. ** Never same person as designer or reviewed design submitter. Completed, unarchived work retains its ordinary email scope. Archived reads and the authorized restore command await D01/D03. Deny workflow changes and attachment uploads on archived records. D04 leaves all Check grants closed until the actor is approved. D07 leaves copy self-review closed pending a decision.

## Policy semantics
- Anonymous users: no application data, no file listing/read, no protected RPC execution. Deny by default on each table; grant only required privileges.
- `is_active()` uses live profiles; `has_system_role(role)` uses live role grants. `manages_brand(brand_id)` requires active strategist and approved ownership rule. For unarchived emails, `can_read_email(email_id)` checks management scope or active assignment to the target email. Archived reads must pass the separately approved D01/D03 rules. `has_duty(email_id,duty)` requires exact current assignment and active profile. Names proposed; derive identity via auth.uid(), not caller input.
- Brands/flows: strategist sees managed records; assigned users see only parent context necessary for assigned email, not all sibling tasks. Email, assignments, history, submissions, reviews and attachment reads inherit email scope. Minimize personnel fields; no broad staff email list for ordinary users.
- Writes: deny direct writes to workflow/status/version, approvals, client decisions, event log, assignment, roles and active flags. Use authorized RPCs with live checks and locks. Secure definer helpers against RLS recursion and privilege leakage. No permissive policy that accidentally ORs open access.
- Privileged account functions: verify token, active admin, MFA assurance; validate input; server-side Auth Admin API only; audit account management without secrets. Prevent last active administrator removal; use controlled bootstrap. Handle partial invite/profile failures with retry/reconciliation. Revocation blocks subsequent DB/API/storage requests even with a previously issued token; revoke sessions when supported, clear client state. Document already-issued signed link expiry risk.
- Migration 2 adds a restrictive live-session policy to the Migration 1 own-profile read. The own-role RPC returns only current role names for the active caller with a live session. Invitation, account and audit records stay private. The Edge Function verifies identity and AAL2, and service-only RPCs recheck the current Admin grant and verified provider session inside the transaction. Only the database owner can invoke the private Admin appointment and recovery procedure. [I4/I5 lifecycle and operator contract](MIGRATION_2_IDENTITY_LIFECYCLE.md)
- Storage: private bucket; object access requires matched attachment metadata, email scope and active account. Authorize upload for generated path; finalize metadata/size checks; cleanup orphan/pending uploads using protected task. Reject traversal, executable/unsafe formats and oversize uploads according to approved policy; do not render arbitrary HTML/SVG inline. Prefer authorized download; short-lived signed URLs only when necessary. External asset URL access depends on external provider, not RLS.
- Use HTTPS, restrictive CORS for Edge Functions, CSP and security headers, no secret values in VITE variables. Validate inputs on server and client; client validation never substitutes for DB checks.

## Review checklist
- Test each protected operation as unauthenticated, active correct role, active wrong role, different email/brand, revoked role, disabled profile and stale session. Include a multi-role Strategist reviewing their own copy (D07) and checks against decisions with outstanding client revisions (D06). Test direct REST/RPC and Storage, not only buttons.
- Verify assignments cannot be created globally or per brand and conflicting designer/approver assignment is blocked even under concurrency.
- Confirm no access leaks through joins, views, search, counts, error messages, file paths, cached data or signed links. Ensure account administration never grants content access implicitly.
- Only approve production after SEC tests pass and unresolved scope decisions are signed off.
