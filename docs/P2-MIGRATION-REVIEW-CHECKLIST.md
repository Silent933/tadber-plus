# P2 Migration Review Checklist (Catalog & Inventory) — REVIEW ONLY

> Status: **DRAFT checklist**. No DB migration/RLS/seed execution without explicit user approval.
> Target draft: `docs/P2-MIGRATION-DRAFT.sql`
> Update 2026-12-17: the P2 drafts were applied on the approved dev project `xamxvqrvcnuhayhfrvjq` via Supabase SQL Editor after explicit approval. See `docs/P2-EXECUTION-LOG.md` Slice 10 for the applied order and verification results.

## 1) Scope confirmation (before any apply)
- [ ] Confirm target Supabase project (dev): `xamxvqrvcnuhayhfrvjq`
- [ ] Confirm this is **dev/fresh** apply (not production)
- [ ] Confirm backup/snapshot point (or accept fresh-dev risk explicitly)
- [ ] Confirm apply method (Supabase SQL Editor / CLI) and who runs it
- [ ] Confirm we apply **P2 schema only** first (RLS section reviewed separately)

## 2) Draft SQL safety checks (static review)
- [ ] No `DROP TABLE` / destructive statements
- [ ] Uses `create table if not exists` / additive changes only
- [ ] FKs point to expected Core tables (`tenants`, `branches`, `users`, `taxes`, `currencies`)
- [ ] Unique constraints match business rules (SKU per tenant, barcode per tenant, etc.)
- [ ] Indexes exist for common filters (`tenant_id`, product/variant/warehouse refs, movement time)
- [ ] Numeric precision is acceptable for qty/cost/price (`numeric(18,6/8)`)
- [ ] Enum/check constraints match confirmed decisions (cost method `average|last`, movement types, statuses)

## 3) Business-rule alignment (must match confirmed P2 decisions)
- [ ] Costing supports `average` and `last` (default `average`)
- [ ] Negative stock is **forbidden by default**; exception path is explicit (`allow_negative_stock`/override flags exist)
- [ ] No max negative limit in schema (policy handled in service/RPC layer)
- [ ] Batches/expiry supported (tables/fields exist) and optional per product
- [ ] Units/conversions supported (base unit + conversion factors)
- [ ] Scale barcode rules table exists (configurable rules)
- [ ] Bundles modeled as components (sum-of-components pricing policy enforced later in service)
- [ ] Images metadata table exists (storage path/url) — no secrets/buckets hardcoded

## 4) RLS/permissions review (DO NOT apply blindly)
- [ ] RLS section in draft reviewed separately from schema creation
- [ ] Policies cover all new P2 tables (catalog + inventory + imports/batches/transfers/counts)
- [ ] Tenant isolation enforced on every table (`tenant_id`)
- [ ] Write policies align with RBAC intent (Owner/Admin/Manager/Inventory Manager/etc.)
- [ ] No policy grants cross-tenant access
- [ ] Helper functions (if any) reviewed for security definer/search_path safety

## 5) Apply plan
1. Review `docs/P2-MIGRATION-DRAFT.sql` and this checklist
2. Apply schema (and only approved sections) on dev
3. Run SQL smoke checks (tables exist, RLS enabled where intended, basic selects under RLS)
4. Verify app reads (`/api/v1/catalog/*`, `/api/v1/inventory/*`) against dev
5. Record result in `docs/P2-EXECUTION-LOG.md`

## 6) Post-apply smoke checks (after approval+apply)
- [ ] `categories`, `products`, `product_variants`, `units`, `price_lists` exist
- [ ] `warehouses`, `stock_items`, `stock_movements`, `stock_batches` exist
- [ ] `GET /api/v1/catalog/categories` returns 200 (or empty data) with valid JWT
- [ ] `GET /api/v1/inventory/warehouses` returns 200 (or empty data) with valid JWT
- [ ] No cross-tenant leakage (RLS quick check)
- [ ] No service-role dependency introduced in API code

## 7) Risks / notes
- Draft contains RLS guidance/sections; applying schema+RLS together should be an explicit decision.
- Some constraints (e.g. negative-stock exception approval workflow) are application/RPC-level, not DB-only.
- `stock-items?q` and low-stock filtering in API are best-effort for now; optimize with SQL/RPC after schema is live.
