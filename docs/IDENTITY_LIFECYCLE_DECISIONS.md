# I4 and I5 identity lifecycle decision packet

**Status:** Open for stakeholder review. The recommendations below need explicit approval before Migration 2.

The approved I1–I3 contract already establishes invite-only onboarding, inactive-by-default UUID-linked profiles, private role storage, least privilege, and deny-by-default access. The permissions baseline requires active Admin access and server-side MFA for privileged account functions, live revocation, and protection of the last active Admin. The choices below define how those controls would operate. [Migration 1 contract](IDENTITY_MIGRATION_1.md#decision-record) · [Permissions](PERMISSIONS.md)

## I4 — Invitation, activation, recovery, and revocation

| Decision for review | Recommendation | Alternative and trade-off |
|---|---|---|
| Invitation completion | An active Admin at AAL2 requests a staff invitation through a trusted server. Bind an expiring, single-use invitation record to the Supabase Auth UUID. The server verifies the provider’s onboarding proof for that identity, confirms the matching pending invitation, and consumes it atomically with profile activation. An ordinary login, password recovery, or browser-provided flag cannot activate an account. | Manual Admin activation after independent identity verification is viable when email delivery is unavailable. It adds a second operator action and needs its own proof and audit procedure. |
| Expiry, resend, and reconciliation | Confirm a proposed 24-hour application invitation window, capped by any shorter provider expiry. Reissuing an invitation invalidates the previous application intent. Reconcile partial Auth/profile failures against the same verified Auth UUID. Keep missing or partial profiles inaccessible, record the outcome without secrets, and make repeated acceptance idempotent. | A shorter invite window reduces exposure and increases resend workload. Confirm the window, allowed redirect URLs, and who may resend or cancel. |
| Password and factor recovery | Use Supabase’s recovery flow with exact allowlisted redirects and verified mail delivery. Recovery can restore sign-in to an active account, with app access still determined by live status and roles. Route lost Admin factors through the I5 operator procedure with identity verification, new factor enrollment, and revocation of old sessions where supported. | Operator-assisted password recovery is an option if email delivery is unavailable. Approve a separate procedure and acceptance evidence before relying on it. |
| Privileged operations and revocation | Require a verified caller token at AAL2, an active profile, and a current Admin grant on every invite, deactivation, and Strategist grant/revoke. Recheck authorization at the mutation boundary. Derive the actor from the authenticated caller. Use protected database state for subsequent permission decisions so already-issued tokens lose access after revocation commits. Revoke sessions where supported and audit the action. | Waiting for token expiry would leave a stale-access window and conflicts with the approved live revocation baseline. Existing signed URLs expire on their own schedule and need a separately documented lifetime if used later. |

**Approval requested:** Confirm the invitation proof and activation path, expiry and resend rules, recovery owner and delivery channel, and AAL2-gated Admin-only Strategist grant/revoke. The live application must reject unauthorized actions even when a client bypasses the UI.

## I5 — Admin appointment, recovery, and last-Admin protection

| Decision for review | Recommendation | Alternative and trade-off |
|---|---|---|
| First Admin | A designated operator provisions one named person through an audited out-of-band process after verifying identity and MFA enrollment. Restrict the first appointment to the verified zero-Admin bootstrap state under the same lock used for Admin-changing operations. Record the person, operator, approval, and outcome. Keep bootstrap outside public RPCs, seed data, and application routes. | A temporary in-app bootstrap route would introduce an externally reachable privileged surface and require a separate threat review. |
| Additional Admins and emergency recovery | Keep Admin appointment and emergency recovery operator-controlled initially, with explicit independent approval and attribution. Complete a replacement appointment before removing the current last active Admin. Confirm the authorized operator and approver roles, identity-verification method, and recovery custody before use. | An in-app appointment flow could reduce operator work. It would require an expressly approved authority model, reauthentication, independent approval, and equivalent concurrency protection. |
| Last active Admin | Serialize all Admin grant, revoke, and deactivation paths on the same database lock. Recheck actor and target under that lock, and reject any transition that would leave zero active Admins after bootstrap. Apply the same invariant to the approved operator path. Keep profile and grant attribution. | A preflight count alone allows simultaneous changes to remove the last two Admins. Maintaining two appointed Admins helps recovery but still requires transactional enforcement. |

**Approval requested:** Confirm who can authorize and execute first and subsequent appointments and emergency recovery, whether any appointment belongs in the app, and whether the recommended invariant and audit evidence meet operational needs.

## Remaining Sprint 1 acceptance

| Gate | Evidence still required |
|---|---|
| Migration 1 live authorization | An independent dispatcher and separate authorization for the protected workflow. Capture a full passing Auth, PostgREST, and rollback-only integrity run, including signup denial, valid and invalid login, own-profile and cross-user isolation, direct writes and private role access, and deactivation using an existing token. The earlier run proved anonymous profile denials before stopping at signup. |
| Independent migration replay | An approved fresh disposable target. Compare canonical history, catalog, grants/RLS, and generated public types. The first hosted apply and type generation are complete. The second clean replay is pending. |
| I4/I5 and lifecycle delivery | Record approval, then separately implement and test the approved lifecycle. Verify invite and password recovery delivery, expired/replayed/wrong-account invitations, interrupted provisioning, AAL1 denial and AAL2 success, unauthorized direct privileged calls, existing-token Strategist revocation and deactivation, controlled bootstrap and recovery, and concurrent last-active-Admin protection. AC-01 and AC-02 remain open. AC-03 still needs live login and scoped dashboard evidence. |
| Staging and developer setup | Verify the approved private repository destination and access-restricted synthetic staging, or record the deployment blocker. Approve the staging domain, Auth redirects and transactional mail arrangements before testing delivery. Local Docker replay remains unverified in Cloud after the storage failure. |

Agent 1 retains canonical migration ownership. Agent 3 coordinates integration, staging and live evidence. D05, D07, D08, and the remaining D09 decisions stay open. [Sprint 1 tasks](TASKS.md) · [Acceptance criteria](TESTING.md) · [Deployment](DEPLOYMENT.md)
