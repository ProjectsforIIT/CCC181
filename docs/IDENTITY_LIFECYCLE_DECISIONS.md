# I4 and I5 identity lifecycle decision packet

**Status:** I4 and I5 policies approved on 4 December 2026. Operational gates remain open. [Migration 2 implementation and review](MIGRATION_2_IDENTITY_LIFECYCLE.md)

I1–I3 still govern UUID-linked profiles, inactive-by-default access, private roles, and deny-by-default database permissions. [Migration 1 contract](IDENTITY_MIGRATION_1.md#decision-record) · [Permissions](PERMISSIONS.md)

## I4 — Approved identity lifecycle

- Employee registration is invitation-only. Activation requires server-verified, single-use invitation proof tied to the correct Auth UUID. An invitation is valid for at most 24 hours and any shorter provider expiry applies.
- Active MFA-verified Admins may resend and cancel. Resend invalidates the previous invitation. Incomplete provisioning stays inaccessible. Repeated acceptance is idempotent.
- Supabase email password recovery is approved. Privileged operations require a valid AAL2 session, active profile, and current Admin role. Only Admins can grant or revoke Strategist access. Revocation affects subsequent protected requests as soon as the mutation commits. Authorize on the server and retain chronological audit evidence.

## I5 — Approved operator-controlled Admin management

- A technical operator acting under company authorization carries out appointments and emergency recovery after a separate company-authorized approver authorizes them. Verify identity and MFA enrollment before appointment.
- Bootstrap the first Admin through a controlled, audited out-of-band procedure. There is no public bootstrap endpoint, default Admin credential, or in-app Admin appointment.
- Serialize Admin grants, revocations and deactivations under a common transaction lock. Prevent removal or deactivation of the last active Admin. Appoint a replacement first and preserve attribution and audit history.

## Operational decisions still open

Confirm the named operator and independent approver, the company identity-verification procedure, production credential and emergency recovery custody, transactional mail provider and verified sender, staging and production domains, and exact Auth redirect URLs. None of those operational choices are authorized by the policy approval.

## Remaining Sprint 1 acceptance

| Gate | Evidence still required |
|---|---|
| Migration 1 live authorization | Passed on the first disposable project. All 69 logged assertions passed, including Auth, PostgREST, rollback-only integrity checks, and fixture cleanup. [Live run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47153319649) |
| Independent migration replay | Passed in a fresh GitHub-hosted Docker stack under the approved hosted/local parity limits. History, catalog, grants/RLS, all 69 assertions, generated public types, and cleanup verified. [Replay evidence](MIGRATION_1_RUNNER_REPLAY.md#evidence-and-parity-limits) |
| I4/I5 and lifecycle delivery | Policies approved and implementation under review. Offline Edge and PostgreSQL tests pass. Verify deployed Supabase Auth integration, real AAL2, invite and recovery delivery, and operational approvals before closing AC-01 or AC-02. Migration 1 verified valid and invalid login for AC-03, and scoped dashboard evidence remains open. [Migration 2 verification gates](MIGRATION_2_IDENTITY_LIFECYCLE.md#operational-acceptance-and-validation) |
| Staging and developer setup | Verify the approved private repository destination and access-restricted synthetic staging, or record the deployment blocker. Approve the staging domain, Auth redirects and transactional mail arrangements before testing delivery. Local Docker replay remains unverified in Cloud after the storage failure. |

Agent 1 retains canonical migration ownership. Agent 3 coordinates integration, staging and live evidence. D05, D07 and D08 were subsequently approved for Sprint 2. The remaining D09 hosted and operational decisions are open. [Sprint 2 decisions](SPRINT_2_DECISIONS.md) [Sprint 1 tasks](TASKS.md) · [Acceptance criteria](TESTING.md) · [Deployment](DEPLOYMENT.md)

## Second independent Migration 1 replay

Both hosted Free slots were occupied. The approved fresh local alternative passed on GitHub-hosted Ubuntu. The steps below describe the replay procedure for future use if separately authorized. [Runner replay evidence](MIGRATION_1_RUNNER_REPLAY.md)

1. Have the project owner check the actual Free project capacity and approve a fresh synthetic-only target. Supabase documents a limit of two active Free projects across organizations where the account is an owner or administrator. If the original project and the first disposable project both count against that limit, use a fresh local Supabase stack on a Docker host with adequate storage as the proposed alternative, subject to approval of the local evidence. If hosted parity is required, wait for a Free slot or seek separate approval for a sequential replay that preserves the first disposable project's evidence. Keep the original project and its data isolated. [Supabase billing FAQ](https://supabase.com/docs/guides/platform/billing-faq)
2. Verify a fresh baseline and empty migration history, PostgreSQL major, Auth and PostgREST settings, and target isolation. A second hosted target requires separately reviewed target bindings and guards. Retain verified TLS, main-only execution and independent deployment approval. With separate execution authorization, use pinned CLI 3.5.0 to apply the unchanged canonical SQL.
3. Run the same authorization and cleanup matrix. Compare the canonical migration version, normalized catalog, constraints, RLS and effective grants, and generated public TypeScript types with retained hosted evidence and the reviewed catalog contract. Record differences and review the evidence against the approved parity limits. [Migration 1 verification matrix](IDENTITY_MIGRATION_1.md#synthetic-fixtures-and-security-test-cases)
