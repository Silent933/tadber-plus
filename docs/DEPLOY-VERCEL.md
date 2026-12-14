# Vercel deployment (Tadber / web-admin)

## Recommended Vercel project settings

- **Framework Preset:** Next.js
- **Root Directory:** `apps/web-admin`
- **Install Command:** `npm install`
- **Build Command:** `npm run build`
- **Output Command:** (default)

> This repository is a monorepo. Deploy only `apps/web-admin` for now.

## Environment variables (when DB/auth wiring is added)

Do NOT commit secrets. Add these in Vercel Project Settings > Environment Variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only, only if needed)
- `SUPABASE_DB_URL` (server-only, only if needed)

See `apps/web-admin/.env.example`.

## Notes

- SQL migrations in `supabase/migrations/` are **not** executed by Vercel.
- Apply DB migrations manually/CLI with explicit approval and backup.
- Current web-admin is a P1 implementation (Auth + tenant bootstrap + core settings + audit UI).

## P1-A local verification (completed)

- `npm install` (workspace): completed
- `npm run lint:web`: passed
- `npm run build:web`: passed (Next.js production build)

## P1-A hardening notes

- `next` pinned to 14.2.35 (patched 14.2.x line) + eslint-config-next added for lint/build checks.
- Fixed UTF-8 BOM issue in generated/edited JSON/text files that broke Next.js build.
- Added minimal P1 scaffolding files for upcoming phases (`src/lib/env.ts`, `feature-flags.ts`, `api-response.ts`).

## P1-B (Auth + Tenant bootstrap) implemented

- Routes added: `/login`, `/onboarding`, `/app`, `/me`
- Supabase SSR wiring added (middleware + server/browser clients)
- Bootstrap flow creates: tenant + main branch + user profile + Owner role + user_role + base currency
- Build/lint verified after P1-B

### Required env vars (Vercel / local)

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

## P1-C/P1-D (Core settings + basic RBAC/Audit UI) implemented

- Settings pages added under `/app/settings`:
  - `/app/settings/currencies` (currencies + manual exchange rates)
  - `/app/settings/taxes`
  - `/app/settings/payment-methods`
  - `/app/settings/sequences`
  - `/app/settings/users-roles` (basic role create + role assignment)
- Audit log UI added: `/app/audit`
- Server-side guards added (P1 simplification) and audit log inserts for settings changes.
- No push performed (deferred by user).

## P1-E Prep/Apply status

- Onboarding now tries RPC `public.bootstrap_tenant(...)` first (RLS-safe path), with a temporary fallback to legacy direct inserts if the RPC is not installed yet.
- RLS draft SQL: `supabase/migrations/202612080002_core_rls_draft.sql`
- **Dev apply status (project `xamxvqrvcnuhayhfrvjq`)**: applied with explicit user approval via Supabase SQL Editor; editor reported `Success. No rows returned`.
- **Post-apply functional verification**: pending (follow `docs/P1-E-RLS-APPLY-CHECKLIST.md`).

### Still pending

- Complete P1-E functional verification on dev (signup/onboarding, login, CRUD, audit, tenant isolation).
- Expand RBAC from P1 simplified guards to full permissions matrix (`docs/PERMISSIONS-MATRIX.md`).
