# Repository Guidelines

SDS: attendance, participant locations, decision reminders and a shared calendar for a single day-support facility. Product requirements: `context/foundation/prd.md`.

## Hard rules

- **Participant data**: only first/last name, decision dates and plan evaluation dates; no health, address or contact fields.
- **No public sign-up**: only the admin creates accounts (password emailed to the user's chosen address); no sign-up page or endpoint for unauthenticated users.
- **Roles**: one admin; caregivers. Admin-only: create/edit participants, rooms, schedules and calendar events; create accounts; reset passwords. Caregivers: mark attendance, move participants between rooms, view. Enforce in RLS policies, not only the UI.
- **Offline-safe marks**: attendance marks and moves recorded offline must never be lost; deliver them when the connection returns.
- **Single facility**: do not add facility or tenant scoping to tables or routes.
- **Tailwind**: merge conditional classes with `cn()` from `@/lib/utils`; never concatenate class strings.
- **API routes**: use uppercase `GET`, `POST` exports; validate input with zod.
- **Migrations**: `supabase/migrations/YYYYMMDDHHmmss_short_description.sql`; enable RLS on every new table with per-operation, per-role policies.
- **React**: no Next.js directives (`"use client"` etc.); hooks go in `src/components/hooks/`.

## Commands

Scripts: @package.json. Before pushing, run the CI checks: `npm run lint`, `npx astro check`, `npm run build`. `npm run smoke` needs a running server (`BASE_URL`) and Supabase with email confirmation off.

Pre-commit hooks (husky + lint-staged) are inactive in a fresh clone; run `npx husky` once.

## Project structure

Astro 7 SSR (`output: "server"`) + React 19 islands, Tailwind 4, Supabase, shadcn/ui on Cloudflare Workers.

- `src/pages/` routes and `api/` endpoints; `src/lib/` clients and helpers (business logic in `src/lib/services/`); shared types in `src/types.ts`.
- shadcn components ("new-york") in `src/components/ui/`, added with `npx shadcn@latest add <name>`. Use Astro components unless the UI needs interactivity, then React.
- Auth: `src/middleware.ts` guards `PROTECTED_ROUTES`; `src/lib/supabase.ts` is the cookie-based SSR client.
- Starter leftovers `api/auth/signup.ts`, `auth/signup.astro` and `auth/confirm-email.astro` break **No public sign-up**: remove them or restrict them to the admin.
- `context/foundation/`: PRD and tech stack; `context/changes/<change-id>/`: per-change plans.

## Testing

No test runner yet; `npm run smoke` (auth flow) is the only automated test.

## Commits & pull requests

Imperative, sentence-case subjects without type prefixes (e.g. `Scaffold SDS from 10x Astro Starter`). PRs target `main`.

## Environment & CI

- Node version: @.nvmrc. Setup and deploy: `README.md`. Cloudflare local secrets go in `.dev.vars`.
- `.github/workflows/ci.yml` runs lint, `astro check`, build (needs `SUPABASE_URL`/`SUPABASE_KEY` secrets) and the smoke test on pushes and PRs to `main`.
