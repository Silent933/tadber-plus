# P2 API Service Scaffold Plan (Draft)

> Documentation-only plan (no runtime scaffold created yet beyond placeholder service folder).  
> Goal: start P2 with Web Admin + API service.

## 1) Decision
- Keep monorepo structure.
- Implement P2 backend contracts in `services/core` (evolve placeholder into real API service), or split later into `services/catalog` / `services/inventory` if needed.
- Recommended now: **single Core API service** with modules (`catalog`, `inventory`) to reduce overhead.

## 2) Proposed structure (when implementation starts)

```text
services/core/
  src/
    index.ts                 # server bootstrap
    app.ts                   # app/router registration
    config/env.ts
    auth/
      supabase-auth.ts       # JWT verification / user context
      rbac.ts
    db/
      client.ts              # postgres/supabase client (server-side)
    modules/
      catalog/
        routes.ts
        schemas.ts
        service.ts
        repository.ts
      inventory/
        routes.ts
        schemas.ts
        service.ts
        repository.ts
    common/
      errors.ts
      http.ts
      audit.ts
      idempotency.ts
```

## 3) Tech (recommended for current repo)

- Node.js + TypeScript
- Fastify (lightweight) or Express (simple)
- Zod for request validation
- Postgres client (`pg`) or Supabase server client (decision at implementation time)
- OpenAPI spec generated later from contract

## 4) P2 implementation order (code)

1. Service bootstrap + health endpoint + env validation
2. Auth middleware (Supabase JWT) + tenant context loader
3. Catalog read endpoints (categories/products/variants/search)
4. Catalog write endpoints (create/update + barcode/units/prices)
5. Inventory read endpoints (warehouses/stock-items/movements)
6. Inventory mutation RPC-backed endpoints (opening/adjust/transfer/count)
7. CSV dry-run/import endpoints
8. Scale barcode rules + decode test endpoint
9. Audit + idempotency hardening

## 5) Safety gates before coding DB mutations

- P1-E functional verification completed (or explicitly waived by user)
- P2 migration draft reviewed and explicitly approved before apply
- RLS policies reviewed for all P2 tables
- No secrets committed

## 6) First implementation task (suggested)

Create API service skeleton in `services/core` with:
- `GET /health`
- request logging
- error envelope
- env loader (no DB calls yet)
- module route placeholders for `/api/v1/catalog/*` and `/api/v1/inventory/*`

This can be done safely without DB migration.
