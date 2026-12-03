# Deployment — Cloudflare Pages + Supabase

**Status:** Instructions for future implementation; no account/project/URL has been provisioned. Free-tier staging is the initial target, not a production SLA. Verify current provider quotas, terms, backup/SMTP restrictions and project pausing at setup using official links below. Production may require paid resources and approved data handling.

## 1. Environments and ownership
| Environment | Resources | Data |
|---|---|---|
| Local | Vite + local Supabase CLI runtime | Synthetic seed only |
| Staging | Dedicated Supabase project + Cloudflare Pages project/preview | Synthetic test data only |
| Production | Separate organization-owned Supabase and Cloudflare resources | Authorized client data only after release approval |
Do not connect untrusted PR previews to production. Use separate project references, keys, auth redirects and configuration. If free quotas cannot support separation, use local plus hosted staging; do not share production secrets or live data with development. Agency owns accounts, MFA and recovery access; minimum necessary collaborator privileges.

## 2. Local setup (Sprint 1)
These instructions apply to the Supabase target after the relevant D09 foundation decisions. Use isolated synthetic fixtures and review any account/data mapping and recovery with the repository and operations owners before a cutover. The current Express app setup is in the [repository README](../README.md).
Install supported Node.js LTS, Git, npm and Supabase CLI via supported installation method. Start local Supabase with Docker-compatible runtime. Scaffold Vite React/TS and install required packages; commit lockfile. Create `.env.example` without real secrets:

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

Use the project's browser-safe publishable key (or documented legacy anon key consistently). All `VITE_` values are public; never put secret/service role keys, DB password, SMTP credentials or access tokens there. Ignore `.env.local` and secret files in Git. Define the npm scripts listed in AGENTS. Run `supabase start`, `supabase db reset` **local only**, generate DB types using CLI, then `npm run dev`. Seed controlled synthetic users through approved local fixture mechanism; no hardcoded production admin credentials.

## 3. Staging backend
1. Create agency/team-approved staging project. Enable TLS, configure Auth site URL/allowed exact redirect URLs, disable public signup, invite-only accounts and admin MFA. Set up custom SMTP when needed for real invitations/recovery; verify flows. Do not use default restricted mail service as production delivery.
2. Inspect migration SQL, test local reset and SQL tests; select and verify staging project ref before linking. Run `supabase link --project-ref <STAGING_REF>` then inspect `supabase db push --dry-run` before `supabase db push` if supported by installed CLI. Never reset remote DB. Keep migration history consistent; avoid dashboard-only schema edits.
3. Deploy only required Edge Functions with `supabase functions deploy <FUNCTION_NAME> --project-ref <STAGING_REF>`; use server-side secret management and verify auth/authorization inside each function. Enable JWT verification where compatible with selected signing setup; never trust unauthenticated requests.
4. Verify RLS/grants on every exposed table/view/RPC, private storage bucket/policies, scoped file paths and protected audit records. Bootstrap initial admin with controlled out-of-band process, enforce MFA and verify no default password. Seed only synthetic data in staging.

## 4. Cloudflare Pages frontend (Day 1 when ready)
1. Connect private GitHub repo in Cloudflare Pages; choose staging project and reviewed staging branch. Set build command `npm run build`, output directory `dist`, project root as appropriate, supported Node version matching repo.
2. Configure staging `VITE_SUPABASE_URL` and browser-safe publishable key in build environment. Separate preview and production project variables. Do not put backend secrets in static frontend builds.
3. Configure SPA routing/fallback so direct navigation to `/emails/:id` loads SPA (verify Pages default SPA handling or explicit supported redirect rule). Add `_headers` for tested CSP, frame-ancestors, nosniff and referrer policy; restrict connect-src to necessary Supabase/auth endpoints and other approved origins. Confirm HTTPS and login redirects.
4. Deploy and record actual URL/commit in HANDOFF. Smoke test login, refresh/deep link, scoped dashboard and unauthorized access. A publicly reachable URL must still require login for all work data. For staging consider additional approved access protection; never treat obscurity as authentication.

## 5. CI and release
Use reviewed branches and CI checks: install locked deps, lint, typecheck, unit/build, DB/authorization and E2E. Never run production migrations automatically from untrusted PRs. Use manual protected production release from reviewed commit and explicit authorization. Production setup repeats steps above with separate project, correct auth redirects/SMTP, approved storage/retention and backups. Apply backward-compatible migrations before matching frontend release; record migration IDs, commit, URLs, release approver and test evidence. Test login/invite/recovery, Admin permissions, scoped task, workflow and private file handling after deploy.

## 6. Backup and recovery
- Agree RPO, RTO, frequency, retention, encryption and owner before operational release (D09). Proposed starting point for review: daily encrypted off-site DB and file backups, pre-migration snapshot/export, 7-day retention; not sufficient if agreed loss window is shorter. Free managed backup/restore options may be limited.
- Export required PostgreSQL schema/data using provider-supported CLI/pg_dump procedure for selected project. Include auth recovery/migration approach and relevant configuration; standard app-only dumps may omit auth, Storage bytes and platform settings. Do not assume passwords/identities can be restored from an incomplete dump. Document exact tested procedure and securely store secrets separately.
- Back up private attachment bytes and manifest (object path, size, hash and DB linkage); database backup alone does not back up file bytes. Use approved encrypted destination and authorized access, not public repo. Record backup timestamps and verify checksums.
- Restore to isolated project; verify users/access recovery, row counts, sample relationships, workflow history, attachment integrity and smoke tests. Measure recovery time and data loss; compare to agreed targets. Delete test copies under retention policy. Do not overwrite production during a drill.

## 7. Rollback and handover
If smoke/security fails: halt rollout, prevent new writes if needed, revert to prior compatible frontend deployment; apply reviewed corrective migration or restore only with approval and impact assessment. Never blindly roll back schema or lose new records. Document incident, timestamps, backup, recovery and retest. Hand over agency-owned credentials via secure channel, administrator guide, maintenance/backup responsibility, dependency updates and remaining issues. Do not retire existing Notion workflow before approved migration and successful UAT.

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
