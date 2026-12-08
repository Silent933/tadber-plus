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
- Current web-admin is a P1 skeleton (no live DB connection yet).

## P1-A local verification (completed)

- 
pm install (workspace): completed
- 
pm run lint:web: passed
- 
pm run build:web: passed (Next.js production build)

## P1-A hardening notes

- 
ext pinned to 14.2.35 (patched 14.2.x line) + eslint-config-next added for lint/build checks.
- Fixed UTF-8 BOM issue in generated/edited JSON/text files that broke Next.js build (Unexpected token ... is not valid JSON).
- Added minimal P1 scaffolding files for upcoming phases (src/lib/env.ts, eature-flags.ts, pi-response.ts) with no DB connection yet.
## P1-B (Auth + Tenant bootstrap) implemented

- Routes added: /login, /onboarding, /app, /me
- Supabase SSR wiring added (middleware + server/browser clients)
- Bootstrap flow creates: tenant + main branch + user profile + Owner role + user_role + base currency
- Build/lint verified after P1-B

### Required env vars (Vercel / local)

- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY

### Security note

- Core tables migration was applied earlier, but **RLS is not enabled yet**. Do not treat this as production-secure until P1-E RLS is reviewed and applied (with explicit approval).