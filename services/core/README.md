# @tadber/core-service (P2 scaffold)

Minimal API service scaffold for Tadber (Catalog/Inventory phase).

## Endpoints (current)
- `GET /health` (public)
- `GET /api/v1/meta/routes` (public, diagnostics: registered routes)
- `GET /api/v1/me` (auth required when `AUTH_REQUIRED=true`)
- `GET /api/v1/catalog/health` (public)
- `GET /api/v1/inventory/health` (public)

### Catalog reads (implemented, RLS-aware)
These read from Supabase REST using the caller's JWT (never the service role key):
- `GET /api/v1/catalog/categories` (`parent_id`, `q`, `is_active`, `limit`, `cursor`)
- `GET /api/v1/catalog/products` (`q`, `category_id`, `type`, `is_active`, `barcode`, `sku`, `limit`, `cursor`)
- `GET /api/v1/catalog/products/:id` (product + variants; `:id` must be a UUID)
- `GET /api/v1/catalog/units` (`q`, `is_active`, `limit`, `cursor`)
- `GET /api/v1/catalog/price-lists` (`q`, `is_active`, `limit`, `cursor`)

### Inventory reads (implemented, RLS-aware)
- `GET /api/v1/inventory/warehouses` (`q`, `branch_id`, `is_active`, `limit`, `cursor`)
- `GET /api/v1/inventory/stock-items` (`warehouse_id`, `variant_id`, `q`, `low_stock`, `negative`, `limit`, `cursor`)
- `GET /api/v1/inventory/stock-items/:variantId/summary` (totals + per-warehouse)
- `GET /api/v1/inventory/movements` (`warehouse_id`, `variant_id`, `type`, `from`, `to`, `limit`, `cursor`)
- `GET /api/v1/inventory/batches` (`warehouse_id`, `variant_id`, `expiring_in_days`, `expired`, `limit`, `cursor`)

Pagination is offset-based for now: `limit` (max 100, default 50) and `cursor` (offset). Responses use `{ data, meta }`.

### Stubs (not implemented yet)
Remaining P2 catalog/inventory write/operation endpoints are registered with validation + RBAC and return `501 NOT_IMPLEMENTED`.

## Error behavior
- `503 DB_NOT_CONFIGURED` when `SUPABASE_URL`/`SUPABASE_ANON_KEY` are missing on read endpoints.
- `502 DB_QUERY_FAILED` when Supabase REST returns an error (details limited to HTTP status).
- `400 TENANT_CONTEXT_REQUIRED` when no tenant context can be resolved.
- Every response includes `X-Request-Id`; JSON errors include `trace_id`.

## Validation
- Query params validated per route (unknown params rejected)
- JSON body must be an object (when provided/required)
- Required fields checked per route
- Unknown body fields rejected on routes with explicit schema
- `Idempotency-Key` required on stock-mutation sensitive endpoints (adjust/opening/damage/transfer complete/count approve/opening-stock commit)

## Env
- `PORT` (default `3001`)
- `NODE_ENV`
- `AUTH_REQUIRED` (`true`/`false`, default: true except test)
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

> No secrets should be committed. Configure env locally/hosting platform.

## Run
- `npm run check -w services/core`
- `node --experimental-strip-types services/core/src/smoke.ts` (local smoke test; no DB required)
- `npm run dev:core`

## Notes / limits
- No writes to the database yet; no automatic migrations.
- P2 tables must exist (see `docs/P2-MIGRATION-DRAFT.sql`, review-only) before reads return data.
- `stock-items?q=` and `low_stock`/`negative` use best-effort filtering (some filtering is post-fetch for now).
