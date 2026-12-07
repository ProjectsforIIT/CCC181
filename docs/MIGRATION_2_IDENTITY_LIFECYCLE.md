# Migration 2 — Identity lifecycle implementation

**Status:** Migration 1 is accepted. Migration 2 merged in PR #19. Its operator-approved MFA factor correction awaits independent review and verification. Hosted rollout remains pending. Agent 1 owns the canonical SQL, Agent 2 owns frontend integration, and Agent 3 reviews the security and staging evidence. [I4/I5 approval record](IDENTITY_LIFECYCLE_DECISIONS.md) · [Canonical Migration 2](../supabase/migrations/20261204022500_identity_lifecycle.sql)

## Authorization and state transitions

- Privileged requests supply an authenticated Supabase bearer token. The Edge Function uses Auth to verify the user, verifies the token claims, and requires `aal2` and a matching session ID. Service-only SQL rechecks that the caller's current profile is active, current private role is Admin, and the same session is live at AAL2 with the verified factor bound by the operator. It checks under the common identity lock before changing data.
- An Admin reserves a generation before contacting Auth. The server creates an unconfirmed Auth identity or reconciles an existing identity created for that same reservation. The trusted Auth app metadata marker supports reconciliation. Application access is determined by database state. The server rejects unrelated existing accounts and mismatched Auth UUIDs.
- The server generates a Supabase email proof for the reserved Auth identity. It binds the provider proof to the invitation generation by digest, creates or verifies the inactive profile, and sends the link through the approved delivery adapter. The link includes a separate randomly generated application secret. Neither proof is returned to the Admin. The application deadline is 24 hours from reservation. Supabase enforces any shorter expiry during proof verification.
- Resend rotates the application digest, provider proof and generation. Cancellation invalidates the generation immediately. A bounded five-minute provisioning lease prevents concurrent generation for the same invitation while an Auth request is in flight. An approved Admin can resend after a failure or expired lease. If Auth consumed a proof before the activation transaction committed, resend generates new proof for the same reserved UUID. Partial work stays inaccessible.
- Acceptance requires both proofs, current invitation state and matching UUID returned by Auth. Activation, generation consumption and audit append are atomic. Repeat acceptance returns a success indicator without minting another session or reactivating a later-deactivated profile. An unsuccessful delivery invalidates only its matching generation. A native password-recovery request can supersede an outstanding provider proof. Resend recovers the invitation for the same Auth UUID.
- The live own-profile and current-role checks deny access after deactivation, Strategist revocation or session invalidation as applicable. Database triggers enforce the last-active-Admin invariant across transactions. The common lock also advances a singleton row to force a stale repeatable-read mutation to abort. The private audit table is append-only and records a monotonically increasing event ID, time, action and attribution. It stores no invitation proof, password, token or email.

## Frontend contract for Agent 2

Use `POST /functions/v1/identity-lifecycle` with JSON. Admin calls carry the active Admin's AAL2 bearer. The endpoint expects the configured app origin for browser requests. A supported account action returns `{ changed: boolean }`; a false value means the current database state required no change. Errors return `{ error: string }` with a 400, 401, 403, 409 or 503 class.

| Action | Request fields | Success payload |
|---|---|---|
| `invite` | `email`, `displayName` | `{ invitationId }` |
| `resend`, `cancel` | `invitationId` | `{ invitationId }` for resend or `{ changed: true }` for cancel |
| `list_invitations` | Action only | `{ invitations: [{ id, email, state, expiresAt }] }`, up to 100 recent records, for AAL2 Admins |
| `list_accounts` | Optional `after` profile UUID from the last row | `{ accounts: [{ userId, displayName, active, roles }] }`, up to 100 profiles ordered by UUID, for AAL2 Admins |
| `grant_strategist`, `revoke_strategist`, `deactivate` | `userId` | `{ changed }` |
| `accept` | `invite` and `proof` from the approved invitation page's URL fragment | `{ alreadyAccepted: false, session: { access_token, refresh_token } }` or `{ alreadyAccepted: true }` |

Keep invitation and recovery routes reachable across session transitions. Hold invitation proofs in memory and clear the fragment before logging or loading additional integrations. Submit them on an explicit user action in the request body and establish the returned session before the new employee sets a password. A repeated acceptance uses sign-in or password recovery. Treat `expiresAt` as an upper bound because Auth can expire the proof earlier. For the account directory, use the last `userId` as `after` and stop on a short or empty page.

Recovery uses Supabase's `resetPasswordForEmail` and `updateUser` with an approved exact redirect. The browser client has automatic URL session detection disabled. Explicitly consume the recovery session with the approved callback format, such as exchanging a PKCE code or establishing a session from an implicit recovery fragment after scrubbing it from the URL. Recovery alone cannot activate a pending employee. Gate protected UI on the live own-profile row. An authenticated user may have no system roles, so use `identity_self_roles()` and MFA state for Admin affordances only. Backend checks remain authoritative.

[Local Migration 2 type snapshot](../src/types/database.lifecycle.ts) includes the public RPC signatures. Only the self-role RPC is callable by the ordinary authenticated client. The retained hosted Migration 1 types stay in `src/types/database.ts` for its replay comparison.

## Operator-controlled Admin procedure

1. Obtain company approval from a separate authorized approver and verify the person through the approved company procedure. Record distinct operator and approver references and the approval reference. Keep credentials, MFA secrets and recovery material out of audit references.
2. For the first Admin, provision the verified Auth identity out of band. Oversee MFA enrollment and independently verify the selected factor UUID belongs to that user and has verified status. Call the private `bootstrap` operation with that exact UUID. The transaction activates the profile, grants Admin, binds the factor and records attribution.
3. For another Admin, start with an active profile, verified email and the verified factor selected under independent approval. Call `appoint` with its UUID. Call `remove` with a null factor only after independent approval. Appoint a replacement before removing the last active Admin. Removing the role removes its binding.
4. For emergency recovery, follow the separate approved identity and custody procedure. Replace the affected factor through authorized Supabase administration. Verify the replacement belongs to the existing Admin and is verified. Call `recover` with the exact replacement factor UUID. This binds the replacement, activates the existing Admin profile and deletes all prior sessions in the same transaction. Confirm that an old session is denied. Sign in again, verify the replacement factor to establish AAL2, and confirm a protected request before closing the case. Provider password recovery resets a password. MFA replacement follows this separate operator procedure.

Only the trusted database owner can call `identity_private.operator_admin(action, target_uuid, display_name, factor_uuid, operator_ref, approver_ref, approval_ref)`. Supply a display name for bootstrap. The previous six-argument signature is removed. The Edge Function exposes no operator action. Audit evidence identifies the operation, subject, factor UUID and approval references. References attest to the company process. The organization still needs to assign its operator and approver and approve identity verification and custody procedures.

During an upgrade, existing Admins without a factor binding keep their role but lose privileged access until independently approved recovery establishes a binding. Rehearse this path and verify a working operator connection before rollout. No factor is automatically approved. If Auth removes an approved factor, its live binding is lost and privilege is denied. Its prior audit attribution is retained. A different provider-verified factor at AAL2 cannot restore Admin access without operator approval.

## Removing cancelled invitations

Send `POST /functions/v1/identity-lifecycle` with the current Admin bearer and body `{"action":"remove_invitation","invitationId":"<invitation UUID>"}`. Show the action only on cancelled rows and ask for confirmation. Reuse the existing Admin AAL2 and account action error handling. The database rechecks that the operator has a live Admin AAL2 session tied to an operator-approved factor.

- `200 {"changed":true}` hides the cancelled invitation from the invitation directory, invalidates its stored provider proof and records `invite_removed` with the actor and invitation UUID. Refresh the list.
- `200 {"changed":false}` means the row was missing, already removed or ineligible. Show neutral feedback and refresh the list.
- `401` or `403` means authentication or authorization is required. Malformed invitation UUIDs receive `400`.

The removed invitation retains its cancelled state, original email reservation and audit references. Resending or accepting it is blocked. Use **Invite an employee** with the corrected address to start a distinct invitation. The corrected address must satisfy the existing uniqueness and Auth checks. Removal does not free the original address for reuse.

### Inactive or incomplete Auth provisioning

An invitation may leave an Auth user with an inactive profile if cancelled after preparation. Cancellation during a provisioning lease can also leave a provider identity without a profile, including when the provider creates it after removal. In disposable PostgreSQL tests, both shapes stayed unable to complete onboarding through the removed invitation. The bound inactive profile had no live workspace access, and reactivation remained ineligible. Removal preserves all Auth users and profiles. Deploying it does not confer permission to clean up those records.

For a separate operator review, inspect the retained invitation's `user_id` and lookup by trusted provider metadata and normalized email using `identity_private.invite_auth_user(invitation_id, email)`. Compare the UUID, active flag, system roles, assignments, ownership and audit references in a read-only review. Treat missing or inactive profiles as candidates for investigation only. Reuse or physical deletion of an original identity requires separate approval and reference checks. Keep active accounts and work records protected, and keep provisioning within the normal verified invitation flow. Do not manually confirm or activate an orphan to clear a reservation.

## Employee reactivation frontend contract

Deactivation retains Admin and Strategist grants, brand ownership, email assignments and historical attribution. These grants and assignments would otherwise become usable again when the profile became active. The additive UAT migration blocks reactivation while any such grant, ownership or assignment remains. It preserves them for a separately approved decision and retains immutable historical attribution.

Send `POST /functions/v1/identity-lifecycle` with the current Admin bearer and body `{"action":"reactivate","userId":"<Auth UUID>"}`. The database rechecks the live, active Admin's AAL2 session against the operator-approved factor. The target must have a confirmed Auth email, an inactive profile and a recorded deactivation as the latest account status transition. A non-accepted invitation matching the target UUID or email blocks reactivation. A retained Admin grant is ineligible for this operation.

- `200 {"changed":true}` activates the profile, deletes all target Auth sessions and records `account_reactivated` with actor and target in the same transaction. Session-linked refresh tokens cascade on deletion. Require a fresh employee sign-in and reload the account directory.
- `200 {"changed":false}` means the account was ineligible or unchanged. Reload the directory and show a neutral message. The directory's inactive flag alone cannot establish eligibility. Leave grants and assignments for separately authorized operations.
- `401` or `403` means authentication or Admin verification is required. A malformed UUID receives `400`. Reuse the existing account action error handling.

Deploy the additive database migration before exposing this Edge action or a frontend control. The historical migration replay and staging manifests retain their previously approved scope.

## Operational acceptance and validation

- Open gates include the named operator and approver, identity verification, credential and recovery custody, approved sender and mail transport, staging and production domains, and exact Auth redirects. The delivery adapter contract is server-to-server HTTPS JSON `{ template: "employee-invite", email, url }` with a server-held bearer secret. Its operational identity and actual delivery are pending. The Edge Function requires `IDENTITY_INVITE_REDIRECT_URL`, `IDENTITY_INVITE_DELIVERY_URL`, and `IDENTITY_INVITE_DELIVERY_KEY`; Supabase supplies the server and anonymous credentials. Keep service keys strictly inside the function. Configure this function's gateway JWT setting for anonymous invitation acceptance only when separately authorizing deployment; the implementation independently verifies all Admin calls.
- Offline checks include the Node Edge request tests, the existing Migration 1 regression suite and a fresh PostgreSQL 17 SQL test with a minimal Auth fixture schema. The native SQL test verifies state transitions, RLS, permission denials, session revocation, and independently connected transactions racing to remove the last two Admins, fail-closed upgrades, rejection of unapproved AAL2 factors, and operator-approved recovery with prior-session invalidation. It applies both original migrations and the corrective migration in order.
- To repeat the SQL check, start a **new disposable PostgreSQL 17 cluster** on a private Unix socket with TCP disabled at port `55429`. Install `pg@8.16.3` into a temporary directory with lifecycle scripts disabled. Point `JH_TEST_PG_SOCKET` at the socket directory and `JH_TEST_PG_PACKAGE` at the absolute temporary `node_modules/pg` path, then run `node --test supabase/tests/identity_lifecycle_db.test.cjs`. The script refuses an already-installed Auth schema and creates synthetic fixtures. Destroy the disposable cluster afterward.
- Real Supabase Edge deployment, signed AAL2 tokens, OTP and invitation email delivery, password recovery, and audit operations under company procedures need an independently authorized synthetic environment. Scoped dashboard and original-project incident acceptance are separate. [Testing plan](TESTING.md)
