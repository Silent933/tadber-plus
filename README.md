# Tadber (تَدبير) — Monorepo

Tadber is a multi-tenant, modular, offline-capable shop/business management system (P1 foundation + P2 API scaffold in progress).

## What is in this repo
- `apps/web-admin` — Next.js (TypeScript) admin web app (P1 auth/tenant bootstrap/settings/audit UI)
- `services/core` — Core API service scaffold (Catalog/Inventory read-only endpoints + stubs)
- `packages/shared-types` — shared TypeScript types (placeholder)
- `supabase/migrations` — SQL migrations (manual apply only, explicit approval required)
- `docs/` — requirements, architecture, plans, contracts, checklists

## Quick start (local)
1. Install dependencies:
   ```bash
   npm install
   ```
2. Create env files (do not commit secrets):
   - `apps/web-admin/.env.local` from `apps/web-admin/.env.example`
   - `services/core/.env` from `services/core/.env.example` (optional, for API)
3. Run web admin:
   ```bash
   npm run dev:web
   ```
4. Run core API (optional):
   ```bash
   npm run dev:core
   ```

## Vercel deployment (web admin)
Recommended (monorepo):
- **Framework Preset:** Next.js
- **Root Directory:** `apps/web-admin`
- **Install Command:** `npm install`
- **Build Command:** `npm run build`
- **Output Directory:** (default)

Environment variables (Vercel Project Settings):
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Notes:
- SQL migrations in `supabase/migrations/` are **not** run by Vercel.
- Apply DB migrations manually (with explicit approval/backup).
- `docs/P2-MIGRATION-DRAFT.sql` is draft only (do not apply blindly).

## Checks
```bash
npm run lint:web
npm run build:web
npm run check:core
```

## Important project rules
- No DB migrations/RLS/real-data SQL without explicit approval.
- No secrets/tokens in code, git, or logs.
- Read `AGENTS.md` and `docs/` before major changes.
