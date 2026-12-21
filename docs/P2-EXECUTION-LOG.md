# P2 Execution Log (Catalog & Inventory)

## 2026-12-09 (Slice 1 - in progress)
- Started "big phase" implementation (P2 slice 1): safe foundational CRUD + web-admin scaffolding.
- Planned in this slice (code/docs only):
  - Core API: add RLS-aware Supabase REST write helpers (insert/update) and implement basic catalog/inventory CRUD endpoints (categories/units/price-lists/warehouses) instead of 501.
  - Web Admin: add initial Catalog/Inventory pages for categories/units/price-lists/warehouses (server actions + audit log).
  - Docs: add P2 RLS draft migration file for review (NOT applied automatically).
- Not in this slice:
  - Applying RLS/SQL on Supabase (needs explicit confirmation before execution)
  - Inventory transactional logic (opening balance/adjust/transfer/count approvals) which should use RPC/transactions
  - End-to-end verification against live dev DB in this environment (pending)

### Slice 2 (in progress on same day)
- Added P2 RLS draft migration file for review: `supabase/migrations/202612090001_p2_catalog_inventory_rls_draft.sql` (NOT applied).
- Extended Core API catalog writes (RLS-aware, JWT): `POST/PATCH /api/v1/catalog/products` and product variants create/patch.
- Added web-admin products page (`/app/catalog/products`) with basic create form + default-variant auto-creation for simple products.
- Updated dashboard links.

## Verification (local)
- `npm run check:core` — PASS
- `services/core/src/smoke.ts` — PASS (after smoke update for new 503 write behavior)
- `npm run lint:web` — PASS
- `npm run build:web` — PASS


### Slice 3 (2026-12-16, local code)
- Core API:
  - Added `restDelete` + upsert support in `services/core/src/db/supabase-rest.ts`.
  - Implemented catalog endpoints (real handlers): variant barcodes list/create/delete, product unit-conversions list/put(upsert), variant prices list/put(create/update).
- Web Admin:
  - Added product detail page: `apps/web-admin/src/app/app/catalog/products/[id]` (variants table + create variant form, barcodes add/delete, unit conversions upsert, prices upsert).
  - Linked products list to detail page.
- Verification (local): `npm run check:core` PASS, `services/core/src/smoke.ts` PASS, `npm run lint:web` PASS, `npm run build:web` PASS.
- Not applied: P2 RLS draft migration on Supabase dev (file ready: `supabase/migrations/202612090001_p2_catalog_inventory_rls_draft.sql`).


### Slice 4 (2026-12-16, local code) - Inventory transactional start (RPC + API wiring + UI)
- Core API:
  - Added `restRpc()` in `services/core/src/db/supabase-rest.ts` (JWT/RLS-aware RPC call, no service role).
  - Wired inventory endpoints to RPC calls:
    - `POST /api/v1/inventory/movements/opening-balance`
    - `POST /api/v1/inventory/movements/adjustment`
  - Added basic request validation (UUIDs, qty, reason) before RPC call.
- Supabase (DRAFT migration only, NOT applied):
  - Added `supabase/migrations/202612160001_p2_inventory_rpcs_draft.sql`
  - Functions: `public.inventory_post_opening_balance(p jsonb)`, `public.inventory_post_adjustment(p jsonb)`
  - Features: tenant-scoped idempotency (`stock_movements.idempotency_key`), stock item upsert/update, negative-stock block (override flag), basic avg/last cost update.
- Web Admin:
  - Added pages/forms:
    - `/app/inventory/opening-balance`
    - `/app/inventory/adjustments`
  - Dashboard links updated.
- Verification (local): `npm run check:core` PASS, `node --experimental-strip-types services/core/src/smoke.ts` PASS, `npm run lint:web` PASS, `npm run build:web` PASS.
- Pending / important:
  - Apply P2 RLS draft + P2 RPC draft on Supabase dev (explicit review/approval first).
  - Real end-to-end test with authenticated tenant user (DB + RLS + RPC) still pending.
  - Adjustment negative-delta ledger representation needs review (stock_items is correct; movement sign currently encoded via `reference_type` + abs qty).


### Slice 5 (2026-12-16, local code) - Transfers (MVP)
- Core API:
  - Implemented transfers read/write endpoints (RLS-aware): `GET /api/v1/inventory/transfers`, `GET /api/v1/inventory/transfers/:id`, `POST /api/v1/inventory/transfers` (header+lines), `POST /api/v1/inventory/transfers/:id/complete` (RPC).
  - `submit/cancel` remain scaffold (`501`) for now.
- Supabase (DRAFT migration only, NOT applied):
  - Extended `supabase/migrations/202612160001_p2_inventory_rpcs_draft.sql` with `public.inventory_complete_transfer(p jsonb)`.
  - Transfer completion RPC: locks transfer/items, blocks negative source stock, writes `transfer_out`/`transfer_in` movements, marks transfer completed, idempotent by idempotency key.
  - Added `GRANT EXECUTE` to `authenticated` for inventory RPC draft functions.
- Web Admin:
  - Added `/app/inventory/transfers` (create draft transfer with one line + complete transfer action via RPC).
  - Added dashboard link.
- Verification (local): `npm run check:core` PASS (62 routes), `node --experimental-strip-types services/core/src/smoke.ts` PASS, `npm run lint:web` PASS, `npm run build:web` PASS.
- Pending:
  - Apply P2 RLS draft + P2 RPC draft migrations on Supabase dev (explicit review/approval), then real end-to-end test.
  - Transfer submit/cancel, multi-line UI, batch-destination handling, and stronger atomicity for header+lines create.


### Slice 6 (2026-12-16, local code) - Inventory counts (MVP API + Web UI draft)
- Core API (RLS-aware): added counts endpoints (`GET/POST /api/v1/inventory/counts`, `GET /:id`, `POST /:id/lines`, `POST /:id/submit`, `POST /:id/approve` RPC, `POST /:id/cancel`).
- SQL RPC draft (NOT applied): added `public.inventory_approve_count(p jsonb)` to `supabase/migrations/202612160001_p2_inventory_rpcs_draft.sql` (idempotent, negative-stock guard, writes adjustment movements, marks count approved).
- Web Admin: added `/app/inventory/counts` MVP page (create count, add counted line, submit, approve, cancel) + dashboard link.
- Verification (local): `npm run check:core` PASS (63 routes), `node --experimental-strip-types services/core/src/smoke.ts` PASS, `npm run lint:web` PASS, `npm run build:web` PASS.
- Also added (same local session): `inventory_post_damage_expiry` RPC draft + wired `POST /api/v1/inventory/movements/damage-expiry` in Core API (idempotent, negative-stock guard, batch qty decrement when batch provided). No web-admin UI yet for damage/expiry.
- Also added (same local session): opening-stock CSV import MVP (`POST /api/v1/inventory/import/opening-stock/dry-run` + commit endpoint wired to draft RPC `inventory_import_opening_stock_commit`) and Web Admin page `/app/inventory/opening-stock-import` (dry-run preview + commit).
- Follow-up (same session): added draft uniqueness constraints for count lines in `supabase/migrations/202612160002_p2_inventory_count_line_uniqueness_draft.sql` (DRAFT ONLY, NOT applied); improved cross-links in inventory pages; fixed mojibake in opening-balance/opening-stock-import Arabic UI copy.
- Pending: apply P2 RLS + RPC drafts on Supabase dev, then real end-to-end test (including opening-stock import commit and count-line uniqueness after DB review); add count detail page; finalize ledger sign convention for negative adjustments; add stronger import mapping (SKU/barcode) and row-level warehouse support.


### Slice 7 (2026-12-17 02:33, local) - GitHub push + Vercel check
- Committed and pushed P2 MVP code/docs to Vercel-linked repo: 	adberplus/main (Silent933/tadber-plus.git) commit 4d444d5 (eat(p2): add catalog and inventory MVP flows).
- Local verification before push: 
pm run check:core PASS, 
ode --experimental-strip-types services/core/src/smoke.ts PASS, 
pm run lint:web PASS, 
pm run build:web PASS.
- Post-push verification: waited 60s; https://tadber-plus.vercel.app/ and https://tadber-plus.vercel.app/app returned HTTP 200.
- Pending (blocked): apply P2 SQL drafts on Supabase dev (RLS -> RPCs -> count-line uniqueness) after explicit approval + backup confirmation; run authenticated end-to-end smoke (catalog CRUD, opening balance, adjustment, transfer complete, count approve, damage/expiry, opening-stock import commit); complete P1-E functional verification.

### Slice 8 (2026-12-17, local) - Counts UI Arabic fix + transfer create atomic (RPC draft)
- Web Admin:
  - Fixed mojibake Arabic strings in inventory counts UI: `apps/web-admin/src/app/app/inventory/counts/{actions.ts,forms.tsx,page.tsx}`.
  - Reworked transfer create action to use atomic RPC draft `inventory_create_transfer` (instead of non-atomic header+lines inserts): `apps/web-admin/src/app/app/inventory/transfers/actions.ts`.
  - Opening-stock import actions scanned/verified (no U+FFFD/mojibake patterns found in inventory UI TS/TSX).
- Core API:
  - Switched `POST /api/v1/inventory/transfers` to call `inventory_create_transfer` RPC (atomic header+lines). Removed unused `createTransferLines` call from route.
  - Repo: added `createTransfer` RPC wrapper (`inventory_create_transfer`) and kept legacy `createTransferLines` helper.
- Supabase (DRAFT migration only, NOT applied):
  - Added `public.inventory_create_transfer(p jsonb)` to `supabase/migrations/202612160001_p2_inventory_rpcs_draft.sql` (creates transfer header + lines in one transaction; validates status/warehouses/line qty).
  - Added GRANT EXECUTE for `inventory_create_transfer`.
  - Clarified adjustment ledger convention comment in draft RPC (qty/qty_in_base abs, direction via `reference_type`, `stock_items` is signed source of truth).
- Verification (local): `npm run check:core` PASS (63 routes), `npm run lint:web` PASS, `npm run build:web` PASS.
- Git: committed locally `c49f40f` (counts Arabic fix, pushed to `tadberplus/main`) and `f1191bc` (transfer atomic RPC draft + wiring, local only / not pushed in this step).
- Pending / blockers:
  - Apply P2 SQL drafts on Supabase dev in order (RLS -> RPCs incl. `inventory_create_transfer` -> count-line uniqueness) after backup/restore confirmation. No Supabase CLI/DB credentials found in workspace.
  - Run authenticated end-to-end smoke on dev after apply.
  - Opening-stock import still lacks row-level `warehouse_id`/stronger mapping UI; transfer create now atomic in draft but needs DB apply + real test.

### Slice 9 (2026-12-17, local) - Opening-stock import validation + RPC hardening (draft)
- Core API dry-run now requires resolved `variant_id` + `qty` headers and documents that web-admin supports sku/barcode mapping; optional row `warehouse_id` must be UUID.
- Commit route validates row `warehouse_id`: when present, it must be a UUID and match the single request `warehouse_id`; mismatch returns `VALIDATION_ERROR` (multi-warehouse import still unsupported in MVP).
- RPC draft `inventory_import_opening_stock_commit` now reads row `warehouse_id` when supplied, rejects mismatched row warehouse, and uses it consistently for stock lookup/insert/update/movement insert.
- RPC draft `inventory_create_transfer` now verifies each line `variant_id` belongs to the caller's tenant before writing.
- Files: `services/core/src/modules/inventory/routes.ts`, `supabase/migrations/202612160001_p2_inventory_rpcs_draft.sql`, `docs/P2-EXECUTION-LOG.md`.
- Local verification: `npm run check:core` PASS (63 routes), `npm run lint:web` PASS, `node --check` on modified routes PASS.
- Pending: apply updated RPC draft on dev after backup confirmation; authenticated CSV mismatch/replay smoke.

### Slice 10 (2026-12-17, DEV DB APPLY + VERIFIED) - P2 drafts applied on Supabase dev
- Target: approved dev project `xamxvqrvcnuhayhfrvjq` (dashboard labels the branch `main Production`). User explicitly accepted fresh-dev risk and did not require a backup because no important data exists yet.
- Applied through Supabase SQL Editor in this order:
  1. `supabase/migrations/202612170001_p2_missing_tables_draft.sql` (new additive draft: `product_cost_history`, `scale_barcode_rules`; created with RLS enabled).
  2. `supabase/migrations/202612090001_p2_catalog_inventory_rls_draft.sql` (first attempt failed because the two tables above were missing; transaction rolled back, no partial state).
  3. `supabase/migrations/202612160001_p2_inventory_rpcs_draft.sql` (first attempt failed on `as $` typo in `inventory_create_transfer`; fixed to `as $$`, re-applied successfully).
  4. `supabase/migrations/202612160002_p2_inventory_count_line_uniqueness_draft.sql` (duplicate pre-check returned 0).
- DB verification (SQL Editor, read-only):
  - All 21 P2 tables have RLS enabled; each has 2 policies (select member + write manager).
  - All 7 P2 inventory RPCs exist; both `uq_inventory_count_lines_*` unique indexes exist.
  - Simulated authenticated role with a real owner JWT subject: `is_tenant_member=true`, `can_manage_tenant_settings=true`; a random subject returned false for both.
- RPC functional smoke (executed as one transaction, rolled back afterwards; no test rows left):
  - opening balance OK, replay = duplicate; adjustment +5 OK, adjustment -3 OK.
  - transfer create OK, complete OK, complete replay = duplicate.
  - count approve OK; damage/expiry OK; opening-stock import OK, replay = duplicate.
  - Final on-hand: wh1 = 6, wh2 = 6; post-rollback smoke rows = 0.
- Residual gap: Core API/HTTP end-to-end smoke still needs a JWT/anon key in the local environment; RLS behavior was verified via SQL role simulation instead. P1-E UI onboarding flow remains a manual checklist item.
- Files changed: `supabase/migrations/202612160001_p2_inventory_rpcs_draft.sql` (dollar-quote fix), `supabase/migrations/202612170001_p2_missing_tables_draft.sql` (new), this log.



### Slice 11 (2026-12-20, local audit + user-applied SQL results) - P2/P3 closure prep
- User-applied SQL (Supabase SQL Editor, dev project xamxvqrvcnuhayhfrvjq) results reported in chat:
  1. `supabase/migrations/202612180004_p2_ui_translations_draft.sql` -> Success. No rows returned
  2. `supabase/migrations/202612180003_p2_catalog_storage_and_import_draft.sql` -> Success. No rows returned
  3. `supabase/migrations/202612180001_p3_pos_schema_rls_draft.sql` -> first attempt failed (missing `public.set_updated_at()`), draft fixed locally, re-run -> Success. No rows returned
  4. `supabase/migrations/202612180002_p3_pos_rpcs_draft.sql` -> first attempt failed as cascading effect of (3), re-run after (3) fix -> Success. No rows returned
- Local verification (this session): `npm run check:core` PASS (72 routes), `npm run lint:web` PASS (1 existing warning: next/image in product detail), `npx tsc --noEmit -p apps/web-admin/tsconfig.json` PASS, `npm run build:web` PASS (38 routes). Build confirms routes exist for /app/pos, /app/pos/sync, /app/catalog/import, /app/catalog/scale-barcode-rules, /app/inventory/batches, /app/inventory/alerts, /app/settings/translations.
- Vercel live check (2026-12-20): those same routes returned 404 on https://tadber-plus.vercel.app while older routes returned 200, indicating stale deployment (code not pushed yet).
- Small safe fixes in this session: fixed broken Arabic/encoding in app layout/dashboard/settings labels, removed BOM from `apps/web-admin/next.config.js`, updated `AGENTS.md` rules (SQL paths only; post-SQL audit/design review; push to tadberplus/main after verified completion), added `.gitignore` entries for tsbuildinfo/.tmp.
- Remaining closure blockers (manual/runtime): authenticated end-to-end smoke on dev after applied SQL (POS shift/sale/mixed payment/partial return/Z-report/close, outbox offline+sync conflict handling, catalog image/upload/import dry-run+commit, inventory batches/alerts/count/transfer/adjustment/opening import), then update docs/checklist evidence, commit+push to `tadberplus/main`, and verify Vercel routes + core flows.

### Slice 12 (2026-12-20, authenticated browser smoke) - P2 evidence closed, POS RPC still blocked
- Account: عبدالرحمن / `frs.man1717@gmail.com`, tenant `نواة`, branch `نواة الكرامة`, Owner. Target: `https://tadber-plus.vercel.app/app`.
- Count smoke COMPLETE:
  - Session `96fea34a-a064-4c4c-b085-0c39bf1bea0f` line saved (expected 0, counted 118, note `SMOKE counted 118`).
  - Submitted -> `submitted`, then approved -> `approved`; difference report shows 1 line / +118.
  - Stock verified after approval: main warehouse 228, secondary 10 (previous main was 110 after opening 100 + adjustment 20 - transfer 10).
  - Ledger verified: `adjustment` +118 at 20:27:54 with reference `inventory_count_increase:96fea34a`.
  - Audit log verified: `inventory.count.create`, `inventory.count.line_upsert`, `inventory.count.submit`, `inventory.count.approve` all mapped to user `ac3b3f93`.
- Batches page smoke READ-ONLY PASS: `/app/inventory/batches` loads, filters and table render; 0 batches exist. No UI/RPC path found in this slice to create a batch row (batch quantities are only updated by stock RPCs when a batch already exists). Marked as a functional gap to address later, not a runtime error.
- Alerts page smoke READ-ONLY PASS: `/app/inventory/alerts` loads all three sections (low stock, negative stock, expiry within 30 days) with 0 alerts and no errors.
- Translations smoke COMPLETE:
  - Created an enabled override for English `noAccess`, reloaded and confirmed persistence (`نعم` + saved value), then deleted it via the UI confirm dialog and reloaded to confirm return to `افتراضي`.
  - Audit log verified: `ui_translation.create` then `ui_translation.delete` for `aa5fa2a9`.
- POS smoke still BLOCKED: opening a shift returns `insert or update on table "pos_shifts" violates foreign key constraint "pos_shifts_opened_by_fkey"` on deployed code, confirming the corrected `supabase/migrations/202612180002_p3_pos_rpcs_draft.sql` has not been re-applied after the latest code fixes. User must re-apply that draft manually and share Results/errors before shift/sale/return/Z-report/offline-outbox smoke can continue.

### Slice 13 (2026-12-21, POS/outbox smoke after SQL re-apply + deploy) - PASS with minor gaps
- User confirmed SQL re-apply result for `supabase/migrations/202612180002_p3_pos_rpcs_draft.sql`: `Success. No rows returned`.
- Prereq fix (data): product `شامبو تجريبي` had no unit conversion; added base conversion `PCS = 1` (base/sell/purchase) so POS line resolves unit/base qty. Without it sale failed with `line 1 unit conversion not found`.
- POS shift: open shift succeeded (no FK error). Minor UI issue: success message is not durable after rerender; state is correct.
- Sale (mixed/single payment): invoice `L-02925530` (id `eff8c098-3cba-4508-85c2-2f5c1001f7b1`) total 1500 USD, payments Sham Cash 500 + Cash 1000, receipt shown. Ledger verified: `out` qty 1 @ 2026-12-20 21:42:09 ref `sales_invoice:eff8c098`.
- Return: UI initially failed to render lines because ReturnLines fetched during render; fixed in code (`3328eb5`, useEffect). After deploy, return lines rendered for `L-02925530`; saved full return (qty 1, reason `SMOKE partial return`). Ledger verified: `return_in` qty 1 @ 2026-12-21 00:49:29 ref `sales_return:5b895c9d`.
- Z report/close: first close attempt closed the shift but Z report was hidden because close section was gated by `props.shift`; fixed in code (`d770c00`). After deploy, new shift opened, sale `L-15225165` cash 1500 saved, shift closed with actual cash 1500; UI showed `تم إقفال الوردية` and Z report (1 invoice, sales 1500, returns 0, cash 1500). PASS.
- Outbox/sync: `/app/pos/sync` showed injected pending `pos.invoice.created` event (localStorage outbox), "sync now" changed it to `synced` (RPC `pos_sync_push` path). Real browser-offline network test not tool-exercised; queue+sync endpoint path verified. Cleanup removed test row.
- Remaining gaps (non-blocking but tracked): no batch-creation UI/RPC path (batches read-only); outbox real-offline browser test still manual; minor POS success-message persistence.
