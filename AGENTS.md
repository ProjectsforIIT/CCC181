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
The original `Agile.docx (1).pdf`, pp. 1–3, 7–22, is the functional baseline; the [source reconciliation](docs/REQUIREMENTS.md#source-reconciliation) records diagram conflicts and traceability. This kit proposes a new stack and compressed schedule; review and approve them in Sprint 0. If a requirement conflicts, record the discrepancy and obtain a decision before implementing affected behavior. Do not invent an extra Manager role, campaign entity, global production-role grants, or per-brand production assignments. See decision register in REQUIREMENTS.

## Existing checkout
The existing Express, PostgreSQL and vanilla JavaScript app is the current repository baseline. The stack below is the proposed target. See [D09](docs/REQUIREMENTS.md#decision-register) before changing the foundation or planning a cutover. Follow the approved workstream and gate in [TASKS](docs/TASKS.md).

## Proposed stack and coding rules
- React + Vite + TypeScript, Tailwind CSS, shadcn/ui, React Router, React Hook Form + Zod, TanStack Query; use only needed components.
- Supabase Auth, PostgreSQL, RLS, private Storage; SQL RPCs for transactional workflow mutations; Edge Functions for privileged account/storage operations as necessary. Cloudflare Pages, private GitHub repository. No separate Express server.
- Use strict TypeScript, feature modules, generated database types, reusable components, accessible forms, explicit loading/error/empty states. SQL migrations are the canonical schema; no untracked dashboard edits. Commit lockfile, not credentials.
- Do not add libraries, external integrations, roles, major schema changes or unrelated refactors without justification and approval. Prefer simple native functionality.
- Use snake_case for SQL identifiers, PascalCase for React components and camelCase for TypeScript functions and variables. Use short feature branches and reviewed PRs. One owner coordinates migrations; never overwrite teammate changes or force-push shared branches. Keep commits small and link US/AC IDs.

## Mandatory security rules
- Deny by default; enable RLS on exposed tables and Storage. Test direct API access as anonymous, assigned, unassigned, revoked and privileged actors. UI checks alone are never authorization.
- Invite-only staff accounts; no custom password storage. Admin MFA for privileged operations; verify active account and live grants at each protected operation. No service-role/secret keys in browser or logs.
- Per-email duties (copywriter, designer, design approver, builder); Admin and Strategist are system access roles. Designer and design approver must differ for the same email. Do not grant blanket access to all tasks to ordinary users.
- Workflow mutations use validated actions, transactions, row locks/version checks, immutable submissions/approvals/history and atomic handoffs. Never accept client-supplied actor or arbitrary status. Prevent concurrent duplicate actions. Revoke direct writes to protected fields/tables.
- Private attachments, scoped reads/writes, validated file size/type, controlled links, short-lived download access. Never use real client assets or credentials in tests or preview builds.
- Keep commits, pushes and deployments within the user's authorization. No production deploy, destructive reset, migration against production or data export without explicit authorization. Never bypass security tests or use a secret key to simulate ordinary users.

## Expected commands (after scaffold)
`npm ci`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `npm run test:e2e`, `supabase test db` (or documented equivalent). Define scripts in Sprint 1. Record failures, missing tools, and actual commands; do not pretend they ran. Local resets only on disposable local test databases.

## Definition of Done
Requirement acceptance criteria passed, negative security tests passed where relevant, peer review complete, migrations reproducible, deployed staging smoke test passed or blocker recorded, documentation and handoff updated. A release additionally requires signed-off UAT, verified backup/restore and explicit authorization. Never mark a blocked or mocked feature Done.
