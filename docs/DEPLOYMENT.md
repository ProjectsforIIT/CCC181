# Deployment — Cloudflare Pages + Supabase

**Status:** The synthetic staging backend has eleven verified migrations and both Edge Functions. The Pages application release, hosted smoke tests and hosted-source restoration remain open. See the [current release evidence](#current-sprint-6-evidence) and [pre-UAT rehearsal](PRE_UAT_REHEARSAL.md).

## 1. Delivery model, environments, and ownership

The delivery model is a **one-time software sale**. The development team develops, tests, deploys, and hands over the completed system. JH Studios must be able to operate it after handover without relying on developer devices, personal accounts, credentials, or availability. The sale agreement governs source ownership and licensing, expense allocation, warranty, and any post-sale services.

The proposed production architecture is React on Cloudflare Pages, managed Supabase PostgreSQL and Auth, private Supabase Storage, and approved server-side operations or Supabase Edge Functions. GitHub holds the reviewed source and canonical migrations. Supabase will stay on Free for hosted development, staging, and production. Confirm Free quotas and fit before provisioning. Account arrangements and any separate service costs require company approval under D09. The managed target requires no developer-owned server.

| Environment | Resources | Data |
|---|---|---|
| Local | Vite + local Supabase CLI runtime | Synthetic seed only |
| Staging | Dedicated Supabase project + Cloudflare Pages project/preview | Synthetic test data only |
| Production | Dedicated company-owned Supabase project, Cloudflare Pages project and domain | Authorized client data only after release approval |
Use separate project references, credentials, and Auth redirects for each environment. Keep production data and credentials out of development, staging, and pull request previews. Confirm the hosted staging owner, cost, access list, and retention before provisioning.

| Production asset or responsibility | Proposed accountable party and handover evidence |
|---|---|
| Supabase organization, project, data, and billing | JH Studios controls the organization, project, billing contacts, and administrative recovery. Confirm the plan and approved spend before provisioning. |
| Cloudflare Pages, domain, and DNS | JH Studios controls the Cloudflare account, domain registration, DNS changes, and recovery channels. |
| SMTP and transactional email | JH Studios controls the sending service, sender domain, credentials, billing, and recovery. Verify invite and password recovery delivery. |
| Source, migrations, and release permissions | Confirm repository and CI access under the software sale agreement. The agreement governs source ownership and licensing. Agent 1 remains the sole canonical migration owner during delivery. |
| Admin accounts and developer access | Company-controlled Admin accounts use MFA and documented recovery. Developers receive individual, revocable least-privilege access. Production automation uses company-controlled identities. |
| Recurring costs and operations | Propose JH Studios as the payer for approved recurring hosting, domain, email, and related costs, subject to the sale agreement. Name company operators for monitoring, backups, recovery, and subsequent releases. Agent 3 coordinates deployment and handover during delivery. |

## 2. Local setup (Sprint 1)
These instructions apply to the Supabase target after the relevant D09 foundation decisions. Use isolated synthetic fixtures and review any account/data mapping and recovery with the repository and operations owners before a cutover. The current Express app setup is in the [repository README](../README.md).
Run `npm ci` and `npm run dev` from the repository root with Node 24. The shell runs with sign-in disabled until `.env.local` contains both browser settings from `.env.example`:

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

Use the project's browser-safe `sb_publishable_` key. The dev server supports a standard hosted Supabase origin or `http://127.0.0.1` with a local Supabase port. Production builds accept a standard hosted Supabase HTTPS origin. All `VITE_` settings are public. Store service-role and SMTP credentials in server-side secret settings. Once approved identity migrations exist, use the Supabase CLI and Docker for local resets, type generation and synthetic fixtures. See [local setup](SUPABASE_LOCAL.md) for CLI 3.5.0 and reproducible setup on desktop and laptop environments, and [handoff](HANDOFF.md) for current verification.

## 3. Staging backend
1. Create agency/team-approved staging project. Enable TLS, configure Auth site URL/allowed exact redirect URLs, disable public signup, invite-only accounts and admin MFA. Set up custom SMTP when needed for real invitations/recovery; verify flows. Do not use default restricted mail service as production delivery.
2. Inspect migration SQL, test local reset and SQL tests; select and verify staging project ref before linking. Run `supabase link --project-ref <STAGING_REF>` then inspect `supabase db push --dry-run` before `supabase db push` if supported by installed CLI. Never reset remote DB. Keep migration history consistent; avoid dashboard-only schema edits.
3. Deploy only required Edge Functions with `supabase functions deploy <FUNCTION_NAME> --project-ref <STAGING_REF>`; use server-side secret management and verify auth/authorization inside each function. Enable JWT verification where compatible with selected signing setup; never trust unauthenticated requests.
4. Verify RLS/grants on every exposed table/view/RPC, private storage bucket/policies, scoped file paths and protected audit records. Bootstrap initial admin with controlled out-of-band process, enforce MFA and verify no default password. Seed only synthetic data in staging.

### T12 migration approval gate

The designated synthetic target is `ccc181-dev-replay-01` (`lrqqronkzseghtidunhc`). Its reported starting point is M1 with no Auth users, profiles, role grants, or Storage data. Once the workflow is reviewed and merged, run **Read-only synthetic staging migration preflight** from main and obtain approval in the existing `supabase-disposable` environment. The workflow checks scoped credentials, M1 catalog and baseline, and the exact pending migration list. It has no migration application step.

Before seeking deployment approval, record the preflight run and commit, approved encrypted backup destination and custodian, verified pre-migration logical export and checksums, separate Storage inventory/export, and the approved isolated restore target and rollback owner. The accepted Sprint 5 disposable recovery drill supplies the rehearsal. A staging snapshot and hosted recovery have their own evidence. Preserve Auth settings and migration history in the recovery record. Explicit deployment approval remains required after these checks.

#### Staging release controls

Read-only preflight run [47683922266](https://github.com/ProjectsforIIT/CCC181/actions/runs/47683922266) passed at `4a91c6e`. A temporary exception allowed the requester to get that read-only run past the environment gate. The environment API reports self-review prevention enabled and administrator bypass enabled. Scope the exception to that completed read-only run. Restore administrator bypass to disabled before any migration dispatch. Keep self-review prevention, the independent required reviewer and the main-only branch policy. The mutation workflow checks those settings and the recorded approval against both the original and rerun actors.

At preflight the operator reported that Access protected the placeholder at `jh-studios-staging.pages.dev` and its deployment URL. An approved email PIN worked and automatic deployment was disabled. Application deployment still requires its own Access and SHA evidence.

Before dispatch, obtain explicit staging migration approval for the exact full main commit, identify the independent reviewer and recovery custodian, and configure the custodian's armored public key as `STAGING_BACKUP_PUBLIC_KEY`. Independently confirm its full fingerprint. Keep the private key with the custodian. Agree on encrypted artifact retention and the isolated restore destination. The Sprint 5 recovery rehearsal remains the accepted isolated evidence.

The protected run repeats credential, baseline, Storage inventory and exact eight-migration dry-run checks. It exports the application, Auth, Storage metadata and migration schemas over verified TLS, encrypts the dump to the approved key and retains it with a checksum before applying anything. The M1 inventory must have zero object bytes. The workflow reapplies the preflight before mutation and verifies all nine recorded migration versions and the private attachment bucket afterward. Treat hosted restore verification as separate evidence. If application fails, inspect the read-only history and catalog before planning a retry. Do not reset staging.

### Hosted Edge Functions and demo account approval

Staging migration run [47759839385](https://github.com/ProjectsforIIT/CCC181/actions/runs/47759839385) passed independently at `28cf1d3`. It verified all nine canonical versions and the private attachment bucket. The encrypted backup is [artifact 16033444704](https://github.com/ProjectsforIIT/CCC181/actions/runs/47759839385/artifacts/16033444704). Continue only against `ccc181-dev-replay-01` (`lrqqronkzseghtidunhc`).

1. Record independent approval for the exact main SHA, the two function deployments, the project ref, and the named demo account operator and approver. Keep the main-only environment gate, self-review prevention and disabled administrator bypass. Confirm the project-scoped Supabase deployment binding through secure settings. The database and Data API bindings by themselves do not authorize deployment.
2. Configure `ATTACHMENTS_APP_ORIGIN=https://jh-studios-staging.pages.dev`, a separate server-held `ATTACHMENTS_CLEANUP_KEY`, and `IDENTITY_INVITE_REDIRECT_URL=https://jh-studios-staging.pages.dev/auth/invite`. Confirm the HTTPS site origin and exact callback allowlist. Use Supabase-provided runtime keys. IPv4 loopback, preview aliases and wildcard redirects are outside this hosted configuration.
3. After approval, deploy only `email-attachments` and `identity-lifecycle` from that SHA with the explicit staging project ref. Use the reviewed handler-level authentication configuration for the legacy gateway JWT check, including `--no-verify-jwt` where required. Verify anonymous and wrong-role calls fail closed before using either function. Keep cleanup scheduling gated on a protected operator and secret binding.
4. With SMTP deferred, keep invitation and password-recovery acceptance pending. Leave delivery adapter credentials unset until an approved HTTPS adapter and sender are available. Use an independently approved out-of-band process for synthetic demo accounts. Keep signup disabled and verify identities before creating confirmed Auth accounts with unique credentials delivered privately.
5. The trusted operator enrolls and verifies the first demo Admin's TOTP through the approved Auth process, then uses the documented private bootstrap with the verified factor UUID and separate operator, approver and approval references. Verify password-only access cannot perform Admin operations and the approved AAL2 session can. For ordinary fixtures, approve and create active profiles and only the required roles and assignments through the controlled staging operator procedure. Check least-privilege access with separate test sessions. [Admin procedure](MIGRATION_2_IDENTITY_LIFECYCLE.md#operator-controlled-admin-procedure)

The unused one-run exception has been removed from the workflow. Keep any stale `STAGING_ONE_RUN_APPROVAL` variable absent. This preparation does not apply migrations or configure hosted services.

#### Protected Edge dispatch and smoke fixtures

Use **Deploy reviewed Edge Functions to synthetic staging** on main with the independently approved full SHA. Choose `deploy` explicitly for a deployment. The `diagnostics` default performs read-only inventory. In `supabase-disposable`, supply `STAGING_SUPABASE_ACCESS_TOKEN` for a dedicated Supabase deployment identity whose access is limited to `lrqqronkzseghtidunhc`. Confirm the token can deploy Functions. Keep the existing publishable key binding. Secret names and values are verified by the protected runner; do not supply values in chat or Git.

Before dispatch, independently approve the Auth IDs and minimum grants of the synthetic fixtures. The named operator provisions confirmed Auth users out of band, records their UUIDs and delivers unique credentials by an approved private channel. Create an active profile for a dedicated employee with zero system roles and no work assignments. Bind that fixture's login as `STAGING_SMOKE_EMPLOYEE_EMAIL` and `STAGING_SMOKE_EMPLOYEE_PASSWORD` in the protected environment. Rotate the credential and remove the smoke bindings after acceptance. The workflow checks that employee before deploying and tests anonymous and employee denial for account listing and attachment cleanup afterward.

Enroll and verify the named Admin's TOTP through the approved operator procedure before the private bootstrap call. A separate approver must confirm the Admin's Auth UUID, verified factor UUID and audit references. Keep MFA material with the Admin and verify the approved AAL2 session separately after deployment. SMTP and invitation or recovery acceptance remain deferred.

#### Edge deployment diagnostics

Run [47767507681](https://github.com/ProjectsforIIT/CCC181/actions/runs/47767507681) passed independent approval and employee sign-in, then failed on the first deployment command. Only the generic failure was retained. Use the independently approved `diagnostics` mode to check the hosted inventory. It makes a read-only Management API request to the fixed staging project. A successful list proves read access, while CLI 3.5.0 requires `edge_functions_write` for deployment and `edge_functions_read` for inventory. The CLI can additionally require project or branch read access for target resolution. Use an identity limited to the designated staging project. Before approving any retry, confirm the token's write grant in its issuing settings and compare the inventory with the intended function versions. Deployment failures now emit only reviewed diagnostic categories.

The pinned [CLI 3.5.0 deploy implementation](https://github.com/supabase/cli/blob/v3.5.0/apps/cli/src/shared/functions/deploy.ts) requires hosted mutation consent before bundling. A noninteractive reproduction without `--yes` returned `HostedMutationConsentRequiredError` using a fake project and token. Run [47772304248](https://github.com/ProjectsforIIT/CCC181/actions/runs/47772304248) used that invocation pattern. Its original error is unavailable. The updated command supplies CLI consent only after GitHub's independent approval and the approved SHA check, uses the documented explicit `--remote` target and selects supported API bundling to avoid a Docker dependency. The staging token still needs `edge_functions_write`. The protected read-only inventory uses `edge_functions_read`. Errors expose reviewed codes, HTTP statuses and bounded source locations. Raw provider response bodies stay out of logs.

#### Approved operator sequence for the synthetic demonstration

Use only `ccc181-dev-replay-01` (`lrqqronkzseghtidunhc`) and the Access-protected `https://jh-studios-staging.pages.dev`. Verify the project ref in the Auth project and the approved TLS database connection before any change. Confirm the protected application is actually published before using its UI. Record a separate approver, operator, approval reference, approved account roster, and credential handoff and expiry plan. Keep the existing Auth SMTP configuration and Klaviyo on stakeholder hold.

1. In the designated project's **Authentication → Users**, use **Add user → Create new user** for the approved Admin and each approved demo identity. Use confirmed, staging-only identities, unique generated passwords, and private delivery to the named custodians. Keep public signup disabled. Keep the existing zero-role deployment smoke identity separate.
2. The Admin custodian signs in with the staging publishable key through the approved private Supabase Auth enrollment client. Use the pinned Supabase SDK in a non-persistent client session. Execute `auth.signInWithPassword({ email, password })`, then `auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Staging demo Admin' })`. Show the returned QR only to the custodian in the private session. Scan it, call `auth.mfa.challengeAndVerify({ factorId: enrollment.id, code })`, and check `auth.mfa.getAuthenticatorAssuranceLevel()` reports `currentLevel === 'aal2'`. Treat `enrollment` as the successful enroll response's `data`. Stop on SDK errors. Keep passwords, tokens, QR images, seeds and codes out of shared logs and evidence.
3. The independent approver confirms the Auth UUID, verified TOTP factor UUID and distinct references. The trusted staging DB operator checks the binding using the query below. If an Admin already exists, stop and follow the separate [appointment procedure](MIGRATION_2_IDENTITY_LIFECYCLE.md#operator-controlled-admin-procedure). Otherwise run the canonical bootstrap once.

```sql
-- Bind approved psql variables privately on the verified staging connection.
BEGIN READ ONLY;
SELECT u.id AS admin_uuid, f.id AS factor_uuid
FROM auth.users u
JOIN auth.mfa_factors f ON f.user_id = u.id
WHERE u.id = :'admin_uuid'::uuid
  AND u.email_confirmed_at IS NOT NULL
  AND f.id = :'factor_uuid'::uuid
  AND f.factor_type = 'totp'
  AND f.status = 'verified';
SELECT count(*) AS existing_admins FROM identity_private.system_roles WHERE role = 'admin';
ROLLBACK;

-- Continue only after an exact binding match, zero Admins and independent approval.
SELECT identity_private.operator_admin(
  'bootstrap', :'admin_uuid'::uuid, 'Synthetic Demo Admin', :'factor_uuid'::uuid,
  :'operator_ref', :'approver_ref', :'approval_ref'
);
```

4. Create active profiles for the preapproved Strategist, Copywriter, Designer, Design Approver, Builder and Unassigned Employee. Use the approved UUID and display name for each statement below. An existing profile is a blocker for inspection. Sign in as the Admin at AAL1 and confirm an Admin request is denied. Complete the approved factor challenge and confirm Accounts loads at AAL2. Use the existing Accounts UI to grant **Strategist** only to the designated Strategist. Grant the other duties per email through the work UI.

```sql
INSERT INTO public.profiles (id, display_name, active)
SELECT id, :'demo_name', true
FROM auth.users
WHERE id = :'demo_uuid'::uuid AND email_confirmed_at IS NOT NULL
RETURNING id;
```

5. As Strategist, create **Synthetic Demo Brand → Welcome Sequence**. Create **Launch Preview** with a synthetic brief and deadline, plus **Next Draft** for the queue. Assign distinct Copywriter, Designer, Design Approver and Builder identities. Upload a synthetic PDF and verify an assignee can download it and the Unassigned Employee cannot see the email, attachment or history. Use separate browser profiles for the roles.
6. Move **Launch Preview** through Start copywriting → Submit copy → Request copy revision → resubmit → Approve copy → Submit design → Approve design → Record client pending → Record client approval → Record build complete → Pass Check → Record deployment pending. Use a synthetic HTTPS design URL and synthetic evidence. Keep external sends and deployment confirmation out of this run. Exercise dashboard filters, search and history using the staged records. Record fixture IDs, observed outcomes and approval reference, then hand off the demo access and cleanup plan. Record stakeholder UAT separately if conducted.

#### Gmail invitation delivery

Staging password recovery through Gmail custom SMTP was reported successful. Auth mail and Edge SMTP use separate configuration. Supabase documents Edge egress restrictions on ports 25 and 587 and publishes a Nodemailer SMTP example. Gmail supports implicit TLS on port 465, which is outside the documented block. Hosted Gmail egress and delivery still require a separately approved staging smoke test. [Supabase Edge limits](https://supabase.com/docs/guides/functions/limits#other-limits--restrictions) · [Supabase SMTP example](https://github.com/supabase/supabase/tree/master/examples/edge-functions/supabase/functions/send-email-smtp) · [Gmail SMTP settings](https://support.google.com/mail/answer/7126229)

After independent approval for the staging Edge deployment, set `IDENTITY_INVITE_DELIVERY_MODE=gmail_smtp`, `IDENTITY_GMAIL_SMTP_USER` to the approved sender mailbox, and `IDENTITY_GMAIL_SMTP_APP_PASSWORD` to a dedicated Google App Password in server-only Edge secrets. Keep the existing exact `IDENTITY_INVITE_REDIRECT_URL`. The sender must be eligible for Google App Passwords and approved for the demonstration. Do not reuse the Auth SMTP credential for Edge. The Gmail transport fixes the host and port, validates the TLS certificate and sends only to the invitation recipient. An unset mode retains the verified HTTPS adapter path. Gmail failures do not fall back to another provider.

For the later authorized smoke, use one synthetic recipient and a verified Admin AAL2 session. Confirm receipt and a working invitation, then check cancellation or replacement using a separate synthetic invitation. Record success or a generic error code without retaining invitation links, mail content, proofs, passwords or SMTP transcripts.

### Incremental staging release for reactivation and Gmail invitations

The approved baseline is the existing nine migrations on `ccc181-dev-replay-01` (`lrqqronkzseghtidunhc`). Use **Release reactivation and invitation delivery to synthetic staging** from main with the exact full release SHA, the recovery custodian fingerprint and independent approval in `supabase-disposable`. Keep self-review prevention, main-only deployment and disabled administrator bypass. Reuse the existing scoped deployment token, TLS database bindings and `STAGING_BACKUP_PUBLIC_KEY`. Freeze staging writes during backup and apply. If Storage contains objects, independently approve and retain a separate encrypted object-byte export and supply its reference. The database dump includes application, workflow, Auth, migration and Storage metadata schemas.

Before approval, confirm the server-only secrets `IDENTITY_INVITE_DELIVERY_MODE=gmail_smtp`, `IDENTITY_GMAIL_SMTP_USER`, and `IDENTITY_GMAIL_SMTP_APP_PASSWORD` and the exact `IDENTITY_INVITE_REDIRECT_URL` at the restricted staging origin. The Gmail App Password must be dedicated to the Edge transport. Keep the existing Auth SMTP configuration and Klaviyo hold separate.

The run verifies the nine versions and checksums, requires the CLI dry-run to list only `20261207120000_employee_reactivation.sql`, then saves the encrypted database export. It rechecks the baseline and executes only that reviewed file in a PostgreSQL transaction with its history entry and count checks. Only after confirming ten migrations, stable record counts and a private attachment bucket does it deploy `identity-lifecycle`. Keep the frontend release separate until the following focused checks pass:

- Use an independently approved synthetic employee with no retained role, ownership, assignments or incomplete invitation. With an approved Admin AAL2 session, deactivate and reactivate, confirm stale employee sessions stay denied, then sign in fresh and check the recorded `account_reactivated` event. Confirm an ineligible fixture returns unchanged, and an ordinary employee and Admin AAL1 cannot reactivate it.
- Send an invitation from the approved Admin session to one synthetic recipient. Verify receipt, correct restricted origin, first-use activation and sign-in. Use a separate synthetic invitation to verify cancellation and denial of its old link. Keep links, passwords and mail contents out of logs and handoff evidence.
- If anything fails, inspect current history, function inventory and the encrypted backup evidence before a separately approved recovery or retry. Never reset staging or replay the first nine migrations.

### Incremental staging release for cancelled invitation removal

Use **Release cancelled invitation removal to synthetic staging** from main after independent approval of the exact full SHA, deployment to `lrqqronkzseghtidunhc`, and the recovery recipient fingerprint. This release supersedes the earlier nine-to-ten workflow on current main. It uses the existing TLS bindings, encrypted backup recipient, main-only environment gate, self-review prevention and disabled administrator bypass. Freeze staging writes during backup and application. Supply an approved encrypted object-byte export reference if Storage is nonempty.

The workflow verifies the ten-version starting history and the reviewed file hashes, retains the encrypted backup, and requires the CLI dry-run to identify only `20261207130000_remove_cancelled_invitations.sql`. It applies that file and its history entry in one transaction, checks that record counts and the private bucket remain intact, and verifies eleven versions and service-only removal access before deploying only `identity-lifecycle`. The deployed function preserves Gmail delivery and reactivation. Leave the approved Gmail Edge secrets and Auth configuration in place. If the function deployment fails after migration success, inspect the current staging state and obtain separate approval for an Edge-only retry.

For acceptance, use synthetic fixtures and an approved Admin AAL2 session. Verify a cancelled invitation can be removed exactly once and disappears, while ready and accepted invitations remain unchanged. Verify the removed invitation cannot be resent or accepted, the corrected address can complete the standard invitation path, and an ordinary employee or Admin AAL1 cannot remove invitations. Recheck existing reactivation behavior on a separate eligible synthetic fixture. Keep credentials and links out of evidence. Publish the frontend Remove button only after the database and Edge changes are verified.

### Current Sprint 6 evidence

| Source | Actual result |
| --- | --- |
| GitHub-hosted staging release | The protected nine-to-ten release at `a327684` and ten-to-eleven release at `4b3453c` passed. Each retained an encrypted pre-apply DB backup and deployed `identity-lifecycle` after database verification. The latest retained database snapshot contains ten migration versions. The records establish database and Edge release success. [Nine to ten](https://github.com/ProjectsforIIT/CCC181/actions/runs/47793403607) · [Ten to eleven](https://github.com/ProjectsforIIT/CCC181/actions/runs/47804167669) · [Encrypted backup](https://github.com/ProjectsforIIT/CCC181/actions/runs/47804167669/artifacts/16053350544) |
| GitHub-hosted main CI | All three jobs passed at `4b3453c`. The earlier protected deployment at `938aa58` deployed both functions and verified anonymous and ordinary employee denials. [Main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47803189539) · [Initial Edge run](https://github.com/ProjectsforIIT/CCC181/actions/runs/47776363313) |
| Operator reports | Access protected the Pages placeholder and its deployment URL. An approved email PIN worked and automatic deployments were disabled. Gmail custom SMTP delivered a password recovery email. An application deployment ID and SHA, full password reset, and Gmail Edge invitation delivery are pending evidence. |
| Pre-UAT review | The Cloud network returned a tunnel 403 before reaching Pages. Guide labels and roles were checked against reviewed source. Authenticated hosted usability remains unverified. No confirmed UI defect was identified from the available evidence. |

**Demonstration readiness:** Pending confirmation of the approved Pages build and Access protection, then the independently approved synthetic rehearsal. **Production readiness:** Pending hosted-source recovery acceptance, scheduled cleanup, stakeholder UAT, company ownership and explicit release approval. [User guide](USER_GUIDE.md) · [Hosted rehearsal checklist and restore plan](PRE_UAT_REHEARSAL.md)

### Pre-UAT entry verification at main `4ae89de`

| Check | Result |
| --- | --- |
| Reviewed main | **Pass.** PR #61 is merged. All three CI jobs passed, and the diff from the backend release is documentation only. [Main CI](https://github.com/ProjectsforIIT/CCC181/actions/runs/47838971931) |
| Staging database at release | **Pass.** Run 47804167669 verified the eleven-version baseline and private bucket. [Protected release](https://github.com/ProjectsforIIT/CCC181/actions/runs/47804167669) |
| Current Pages build, Access and Supabase configuration | **Blocked from Cloud.** The HTTPS proxy returned CONNECT 403 before reaching Pages at `/` and `/admin/users`, and before reaching the staging Supabase function endpoint. GitHub deployment records show only the Supabase environment. Pages deployment ID, serving SHA, runtime binding and current Access behavior require operator evidence. |
| Role-based rehearsal | **Pending.** Complete the read-only entry checks below and record fixture approval before running mutation cases. |

1. In Cloudflare **Workers & Pages → jh-studios-staging → Deployments**, open the deployment serving the primary hostname. Record its successful deployment ID, exact URL, source SHA and timestamp. Match the SHA to the approved build. For a manual upload, use its approved build record to establish provenance. If only the placeholder exists or provenance is unavailable, stop and request the separately authorized Pages release.
2. In a fresh browser profile with no Access or app session, open the primary and exact deployment URLs over HTTPS, each at `/` and `/admin/users`. Record whether Access challenges or denies each request before app content loads. Then complete approved Access login and verify the JH Studios React sign-in, **Forgot password?**, and a direct `/admin/users` visit routing to app sign-in while logged out of the app. Record HTTPS and confirm the document CSP permits the intended Supabase origin. Verify the serving build’s `VITE_SUPABASE_URL` provenance is `https://lrqqronkzseghtidunhc.supabase.co` and its key comes from that project’s publishable key. If build provenance is unavailable, the operator can verify the request origin in their browser during an authorized sign-in with an existing synthetic account. Record the origin only. Keep credentials, headers containing secrets, and Access URLs with tokens out of evidence.
3. In the staging Supabase dashboard confirm the project ref, exact Auth Site URL and invitation/recovery redirects, disabled public signup, existing Auth SMTP, approved Admin TOTP and deployed function inventory. Compare read-only migration history with the eleven reviewed versions and verify the attachment bucket is private. In the verified staging SQL Editor, use `select version from supabase_migrations.schema_migrations order by version;` and `select id, public from storage.buckets where id = 'jh-email-attachments';`. Capture only versions and bucket visibility. If anything differs, stop and record the mismatch.
4. Record Pass, Fail, Blocked or Pending for each check, with UTC timestamp and sanitized evidence. Once the entry gate passes, start with the anonymous and Access-approved tester row of the [rehearsal](PRE_UAT_REHEARSAL.md#role-based-execution-checklist). Proceed to fixture actions only within the approved roster and window.

## 4. Cloudflare Pages frontend (Day 1 when ready)
1. Connect the approved private GitHub repository to a dedicated Pages staging project. Set the root to the repository root, the build command to `npm run build`, the output to `dist`, and `NODE_VERSION` to `24`. Limit automatic builds to the reviewed staging branch. Protect the published staging hostname and enabled preview URLs with Cloudflare Access for approved testers, and verify anonymous access is denied before staging smoke tests.
2. Configure staging `VITE_SUPABASE_URL` and browser-safe publishable key in build environment. Separate preview and production project variables. Do not put backend secrets in static frontend builds.
3. Keep the Pages default SPA fallback by publishing `index.html` without a top-level `404.html`. Check that a direct `/emails/:id` request loads the shell and that static assets retain their content types. The build writes `dist/_headers` with CSP, `frame-ancestors`, `nosniff`, and referrer policy. CSP limits outbound requests to the configured Supabase origin. Verify these headers over HTTPS after deployment.
4. Deploy and record actual URL/commit in HANDOFF. Smoke test login, refresh/deep link, scoped dashboard and unauthorized access. A publicly reachable URL must still require login for all work data. For staging consider additional approved access protection; never treat obscurity as authentication.

## 5. CI and release
Use short-lived feature branches in the approved private repository. Require peer review and the `Sprint 1 checks / checks` status on the default branch. The workflow installs locked dependencies, lints, typechecks, runs unit tests, builds, and runs Playwright against a mocked Auth API. Add the blocked database authorization checks once the identity migrations exist. Keep production releases manual, protected, and explicitly authorized. Record migration IDs, commit, URLs, release approver and test evidence. Test login, invite, recovery, and Admin permissions in staging before release.

## 6. Backup and recovery
- Agree RPO, RTO, frequency, retention, encryption and owner before operational release (D09). Proposed starting point for review: daily encrypted off-site DB and file backups, pre-migration snapshot/export, 7-day retention; not sufficient if agreed loss window is shorter. Free managed backup/restore options may be limited.
- Export required PostgreSQL schema/data using provider-supported CLI/pg_dump procedure for selected project. Include auth recovery/migration approach and relevant configuration; standard app-only dumps may omit auth, Storage bytes and platform settings. Do not assume passwords/identities can be restored from an incomplete dump. Document exact tested procedure and securely store secrets separately.
- Back up private attachment bytes and manifest (object path, size, hash and DB linkage); database backup alone does not back up file bytes. Use approved encrypted destination and authorized access, not public repo. Record backup timestamps and verify checksums.
- Restore to isolated project; verify users/access recovery, row counts, sample relationships, workflow history, attachment integrity and smoke tests. Measure recovery time and data loss; compare to agreed targets. Delete test copies under retention policy. Do not overwrite production during a drill.

## 7. Legacy coexistence and cutover

The legacy Express backend serves static login/dashboard pages and implements JWT-cookie login, logout, current-user lookup, and Admin-only employee creation against its PostgreSQL `public.users` table. Keeping it reachable in production would require a separately operated Node/Express runtime, PostgreSQL connectivity, HTTPS, and managed secrets. Its continued use requires explicit hosting and support approval.

- Retain the legacy app and database during evaluation. Inventory staff accounts, dependencies, and records before a cutover.
- Replace login, session handling, and current-user access with verified Supabase Auth and Auth-linked profiles. Replace direct employee creation with approved invite-only account provisioning. Agree on account mapping or re-invitation and required record retention before moving any data.
- Retire legacy pages, routes, and runtime after approved cutover, successful UAT, and a verified rollback path. Preserve required records. Continue the existing Notion workflow until its approved transition and UAT.

## 8. Production handover checklist

- [ ] Deliver reviewed source, canonical migrations, pinned tooling, and the reproducible build and replay procedure. Verify repository and CI access under the sale agreement.
- [ ] Confirm company control of Supabase, Cloudflare Pages, DNS/domain, SMTP, billing contacts, and recovery channels. Record approved plans, spend, and account owners.
- [ ] Provision and test company-controlled Admin accounts with MFA, documented account recovery, and a controlled initial Admin procedure.
- [ ] Rotate delivery credentials as agreed. Store server and CI secrets in approved company-controlled secret stores and verify production automation uses company-controlled identities.
- [ ] Deliver separate encrypted database and Storage backups, a Storage manifest, retention and recovery targets, and evidence of a successful isolated restoration.
- [ ] Deliver the deployment and rollback runbooks. Record release commit, migration sequence, approved change window, stop conditions, and recovery authority. On a failed smoke check, halt rollout and use a compatible prior frontend or a reviewed corrective migration. A restore requires authorization and a data-loss assessment.
- [ ] Deliver employee and administrator guides, the monitoring and incident-response runbook, alert recipients, and named operators for backup, recovery, billing, and dependency updates.
- [ ] Verify operation from company-controlled accounts, revoke developer access and retire delivery-only credentials, then recheck sign-in, invite/recovery, deployment access, and monitoring.
- [ ] Obtain company acceptance testing and release sign-off. Record known limitations, warranty terms, and the boundaries of any paid or agreed post-sale maintenance in the sale agreement.

## Official setup references (verify at implementation)
- https://developers.cloudflare.com/pages/framework-guides/deploy-a-vite3-project/
- https://developers.cloudflare.com/pages/configuration/headers/
- https://supabase.com/docs/guides/local-development
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/platform/going-into-prod
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/pricing
- https://developers.cloudflare.com/pages/platform/limits/
