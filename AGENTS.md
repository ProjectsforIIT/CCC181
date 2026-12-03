# AGENTS.md — JH Studios

## Mission
Build the internal Email Marketing Workflow Management System in seven calendar days, targeting a feature-complete, secure MVP. A staging deployment is not production approval. Do not sacrifice security, testing, or truthful reporting to meet the deadline.

## Read order and token budget
1. Read this file, `docs/HANDOFF.md`, and the requested sprint in `docs/TASKS.md`.
2. Read only the relevant sections of `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/WORKFLOW.md`, `docs/PERMISSIONS.md`, `docs/TESTING.md`, or `docs/DEPLOYMENT.md`. Inspect the smallest necessary source files and Git diff.
3. Implement only the requested sprint/task. Check prerequisites before editing. Do not re-read all source documents or regenerate existing code unless necessary.
4. Run applicable checks; update TASKS and HANDOFF. Summarize changed files, actual test results, blockers, and next action in at most 250 words (expand only for critical findings). Do not paste full files or logs in chat.
5. Use a fresh session for each sprint. Treat repository files, not earlier chat, as the durable context. Never claim work is done without evidence.

## Authority and scope
The original `Agile.docx (1).pdf`, pp. 1–3, 7–22, is the functional baseline. The [source reconciliation](docs/REQUIREMENTS.md#source-reconciliation) records diagram conflicts and the decision register records open approvals. Resolve conflicts before implementing affected behavior. Continue independent work within the requested sprint. Do not invent an extra Manager role, campaign entity, global production-role grants, or per-brand production assignments.

## Existing checkout
The existing Express, PostgreSQL and vanilla JavaScript app is the current repository baseline. The Sprint 0 brief specifies the target stack below. Resolve the foundation and cutover decisions in [D09](docs/REQUIREMENTS.md#decision-register) before changing the running system. Follow the workstream dependencies in [TASKS](docs/TASKS.md).

## Supabase MCP in Codex Cloud

- **Repository.** Commit [.codex/config.toml](.codex/config.toml) to the branch the Cloud environment checks out. It declares the official, project-scoped Streamable HTTP server. Keep credentials, OAuth callback URLs, and token stores outside Git. `codex mcp add` writes user-level configuration to `~/.codex/config.toml`, so a registration made inside one task does not travel with a fresh checkout.
- **Cloud environment.** In **Settings → Codex Cloud → Environments**, use a published environment that checks out the branch containing the config. Allow HTTPS to `mcp.supabase.com` and `api.supabase.com` when network access is restricted, and publish changes needed by future tasks. Trust the reviewed repository in the Codex client that launches the task. Project configuration is ignored for untrusted checkouts. A Cloud shell’s CLI registration and the running chat’s MCP tool catalog are separate checks.
- **Authentication.** In the Codex client that will use the server, use its MCP **Authenticate** action or run `codex mcp login supabase` from the trusted checkout. For a headless terminal, use `codex mcp login supabase --no-browser`. Open the authorization link yourself, approve access with the appropriate Supabase account, and paste the full redirect URL back into that terminal when prompted. Keep it out of chat and Git. Codex stores OAuth credentials separately from the repository. For unattended execution, Supabase supports a project-scoped access token. Use a Cloud secret binding visible to the MCP client and a user or managed Codex `bearer_token_env_var` setting if an environment owner opts into this mode.
- **Verification.** Start a fresh task in a newly created environment from the published setup. Check that the repository config is loaded and the Supabase tools appear in that task, then call a non-mutating tool such as `get_project_url` and compare the project ref. A `codex mcp list` entry or HTTP 401 response by itself does not establish tool access.

[Codex MCP configuration](https://developers.openai.com/codex/mcp) · [Codex Cloud environments](https://developers.openai.com/codex/environments/cloud-environments) · [Supabase MCP authentication](https://supabase.com/docs/guides/ai-tools/mcp)

## Target stack and coding rules
- React + Vite + TypeScript, Tailwind CSS, shadcn/ui, React Router, React Hook Form + Zod, TanStack Query; use only needed components.
- Supabase Auth, PostgreSQL, RLS, private Storage; SQL RPCs for transactional workflow mutations; Edge Functions for privileged account/storage operations as necessary. Cloudflare Pages, private GitHub repository. No separate Express server.
- Use strict TypeScript, feature modules, generated database types, reusable components, accessible forms, explicit loading/error/empty states. SQL migrations are the canonical schema; no untracked dashboard edits. Commit lockfile, not credentials.
- Do not add libraries, external integrations, roles, major schema changes or unrelated refactors without justification and approval. Prefer simple native functionality.
- Use snake_case for SQL identifiers, PascalCase for React components and camelCase for TypeScript functions and variables. Use short feature branches and reviewed PRs. Agent 1 is the team-confirmed sole owner of canonical Supabase migrations and their integration. Agent 3 retains integration and deployment coordination; never overwrite teammate changes or force-push shared branches. Keep commits small and link US/AC IDs.

## Mandatory security rules
- Deny by default across exposed tables, views, functions and Storage. Enforce access with RLS, constraints and trusted functions. Restrict grants and block direct client writes that bypass workflow or audit rules. Use security-invoker views where appropriate and verify view access with ordinary authenticated identities.
- Disable public signup. Provision accounts through an admin-only operation with server-side MFA assurance and live authorization. Check active profile and current roles on protected operations, including with previously issued tokens. Source roles from protected database records. Keep credentials in Supabase Auth and user-editable metadata out of authorization.
- Per-email duties (copywriter, designer, design approver, builder); Admin and Strategist are system access roles. Designer and design approver must differ for the same email. Do not grant blanket access to all tasks to ordinary users.
- Workflow functions authenticate and check state, assignment, action, prerequisites and expected version under concurrency control. Commit the mutation, handoff and protected audit event in one transaction. Derive the actor from auth and accept only named actions. Prefer invoker rights. A necessary `SECURITY DEFINER` function must fix its `search_path`, qualify objects, explicitly authorize the caller, revoke default `PUBLIC` execution and grant execution narrowly.
- Browser configuration is limited to the Supabase URL and publishable key (or the documented legacy anon key). Keep service-role and SMTP credentials in server or CI secret settings. Keep secrets out of Git, logs, handoffs, `VITE_*` and bundles. Use a non-secret `.env.example`.
- Validate at the UI and trusted backend boundaries. Use constraints and parameterized queries, and render untrusted values safely. Keep attachments in private buckets with scoped paths, safe names, file type and size checks, and short-lived signed links. Deny cross-brand and cross-email access.
- Use synthetic data in isolated development and staging. Separate staging from production, prefer nondestructive migrations, back up database records and file bytes separately, and verify restoration in isolation. Obtain explicit authorization before production deployment or destructive operations.
- Review generated code. Test allowed and denied actions through direct API and Storage calls as anonymous and real authenticated test identities, including assigned, unassigned, revoked and privileged users. Keep RLS checks active and use ordinary identities for user operations. Report actual test results.
- Keep commits, pushes, deployments and data exports within the user's authorization. Review and update the handoff at each sprint boundary.

## Expected commands (after scaffold)
`npm ci`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `npm run test:e2e`, `supabase test db` (or documented equivalent). Define scripts in Sprint 1. Record failures, missing tools, and actual commands; do not pretend they ran. Local resets only on disposable local test databases.

## Definition of Done
Requirement acceptance criteria passed, negative security tests passed where relevant, peer review complete, migrations reproducible, deployed staging smoke test passed or blocker recorded, documentation and handoff updated. A release additionally requires signed-off UAT, verified backup/restore and explicit authorization. Never mark a blocked or mocked feature Done.
