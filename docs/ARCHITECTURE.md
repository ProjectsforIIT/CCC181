# Architecture — Proposed implementation

**Status:** Proposed replacement for Vercel-based web/API design in the Agile plan; validate in Sprint 0 (D09). Preserve functional boundaries and four responsibility modules from the requirements mapping.

## Current checkout and target
The existing checkout at baseline `d87aec1` has Express routes for login, logout, current-user lookup and Admin staff creation, a static login/dashboard frontend, and a PostgreSQL users table with `admin` and `employee` roles. This is a source-code inventory. Runtime, live data, and compatibility with the proposed access model are unverified.

D09 owns the foundation decision. If the team chooses Supabase, agree where the scaffold goes in this repository and how staff accounts are provisioned and existing data is handled. Preserve the current app during evaluation. Decide identity mapping and invite/password recovery before any cutover. If the team chooses to extend the existing foundation, revise this target architecture, permission enforcement, and test/deployment contracts before implementation.

## Proposed stack
| Area | Choice |
|---|---|
| Web | React, Vite, TypeScript, Tailwind CSS, shadcn/ui |
| Client libraries | React Router, TanStack Query, React Hook Form, Zod |
| Backend | Supabase Auth, managed PostgREST API, PostgreSQL RPCs, minimal Edge Functions |
| Persistence | PostgreSQL migrations, RLS, private Supabase Storage |
| Hosting | Cloudflare Pages static frontend; Supabase hosted backend |
| Quality | ESLint, TypeScript, Vitest, Playwright, pgTAP/equivalent SQL tests |
| Collaboration | Private GitHub, PR review, CI, separate environments |

```mermaid
flowchart TD
  U[Authenticated JH Studios staff] -->|HTTPS| F[React SPA / Cloudflare Pages]
  F -->|Login / session| A[Supabase Auth]
  F -->|JWT / scoped API| P[PostgREST + RLS]
  F -->|Validated action| R[PostgreSQL RPC]
  F -->|Privileged request| E[Edge Functions]
  P --> D[(PostgreSQL)]
  R --> D
  E --> A
  E --> D
  F -->|Scoped file access| S[Private Storage]
  S -. metadata and policies .-> D
  D --> B[Encrypted database backup]
  S --> C[Encrypted file backup]
```

Client and Klaviyo are external activities done by staff; no API integration. Use one frontend and one managed backend, not microservices. Query accessible rows directly under RLS; use typed RPCs for mutations spanning records or enforcing business rules. Edge Functions handle account invitations and privileged operations requiring secrets. Verify JWT and live permissions in each privileged function; do not forward arbitrary client-controlled actor IDs or expose service keys.

## Module boundaries
| Module | Responsibility | IDs |
|---|---|---|
| M1 Accounts/access | Login, invite, strategist access, account deactivation | 01–03 |
| M2 Work/assignments | Brands, flows, emails, briefs, deadlines, per-email assignments | 04–07 |
| M3 Workflow/handoffs | Submissions, approvals, revisions, check, deployment, next action | 08–15 |
| M4 Files/queries/history | Scoped search, filters, attachments, history, archive | 16–20 |

## Repository layout
```text
src/
  app/               # routes, providers, auth boundary
  components/ui/     # necessary shadcn components
  components/layout/
  features/auth/ accounts/ brands/ flows/ emails/
  features/assignments/ workflow/ attachments/ dashboard/
  lib/               # Supabase client, shared validation/error handling
  types/             # generated database types
supabase/
  migrations/
  functions/         # admin-invite, privileged operations as needed
  tests/
  seed.sql           # synthetic only, no credentials
public/              # _headers, SPA fallback configuration
tests/              # end-to-end suites
.github/workflows/
docs/
AGENTS.md
README.md
.env.example
```
Use one directory per feature (the condensed lines above represent separate folders). Shared UI must not duplicate workflow/business logic.

## Interface contract (proposed)
- Reads: scoped dashboard and detail queries for brands/flows/emails, assignments, submissions, history, attachment metadata. Views must be security-invoker or replaced by safe RPCs; avoid leaking through joins, aggregates or search.
- Mutations: `create_brand`, `create_flow`, `create_email`, `update_brief`, `set_assignment`, `transition_email`, `set_archive` (D03), account access functions (Admin only). Names remain proposed pending contract approval. Prefer one transaction per command.
- `transition_email(email_id, action, expected_version, request_id, payload)` returns updated stage/status/version, event ID and next action; caller derived from verified auth context. Standard errors: unauthenticated, forbidden, invalid input, missing prerequisite, conflict/stale version, not found. Avoid exposing existence of unauthorized records.
- Proposed versioned email writes share `email_id`, `expected_version`, and `request_id`; affected commands include brief updates, assignments, transitions, and archiving. Scoped reads expose the version needed for a subsequent command. See [DATABASE](DATABASE.md#relationships-and-invariants) and [WORKFLOW](WORKFLOW.md#transaction-contract).
- Client invalidates scoped query caches after successful mutation; clear cached data on logout and identity change. No reliance on Realtime; refetch on focus and after actions for MVP.
- Files: validate metadata; store under generated email-specific object paths, never trust user-chosen paths. Download through scoped private API or short-lived signed link after authorization.

## UI routes (proposed)
The screen flow SCR-01–SCR-12 covers login, queues, brands, the email workspace, stage actions and archive. Use it as navigation and interaction reference. Apply the approved account-provisioning and scope rules to the create-user form (SCR-04) and archive view (SCR-12).
`/login`, `/dashboard`, `/admin/users`, `/brands`, `/brands/:id`, `/flows/:id`, `/emails/:id`, `/archive`. Use one email workspace with Brief, Copy, Design, Build, History and attachments; show stage, status, deadline, current responsibility and permitted actions. Guard routes for usability; database policies enforce security. Do not build a separate dashboard for every production duty.

## Tradeoffs
Managed backend reduces infrastructure work and avoids maintaining Express. Free-tier quotas, SMTP restrictions, project pausing, recovery limitations and client data policy require review; no uptime guarantee. Use synthetic data in dev/staging; production resources isolated. See DEPLOYMENT.
