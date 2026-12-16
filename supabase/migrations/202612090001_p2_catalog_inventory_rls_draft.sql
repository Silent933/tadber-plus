-- Tadber (tadber) - P2 Catalog & Inventory RLS draft (REVIEW ONLY / NOT APPLIED)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without explicit review/approval.
-- Purpose:
--   - Enable RLS on P2 catalog/inventory tables.
--   - Add tenant-isolation policies aligned with P1 helper functions.
--
-- ASSUMPTIONS / DEPENDENCIES:
--   - P1 helper functions already exist:
--       public.is_tenant_member(uuid)
--       public.can_manage_tenant_settings(uuid)
--   - Service role is used only by trusted backend jobs (not browser/client).
--   - This draft uses a simple P2 policy model:
--       * SELECT: tenant members
--       * INSERT/UPDATE/DELETE: tenant settings managers (Owner/Admin/Manager via P1 helper)
--     Fine-grained RBAC (inventory manager vs viewer etc.) should be enforced later
--     by app/API and/or tighter policies.
--
-- IMPORTANT:
--   - Applying RLS before policies exist/fit can lock the app.
--   - Review table coverage and role model before execution.
-- -----------------------------------------------------------------------------

begin;

-- Enable RLS on P2 tables
alter table public.categories enable row level security;
alter table public.units enable row level security;
alter table public.product_unit_conversions enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_barcodes enable row level security;
alter table public.price_lists enable row level security;
alter table public.product_prices enable row level security;
alter table public.product_cost_history enable row level security;
alter table public.product_images enable row level security;
alter table public.product_bundles enable row level security;
alter table public.product_bundle_items enable row level security;
alter table public.warehouses enable row level security;
alter table public.stock_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_batches enable row level security;
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_lines enable row level security;
alter table public.inventory_counts enable row level security;
alter table public.inventory_count_lines enable row level security;
alter table public.scale_barcode_rules enable row level security;

-- Helper macro pattern (repeat per table)
-- NOTE: PostgreSQL has no macros; policies are explicit for review clarity.

-- categories
drop policy if exists categories_select_member on public.categories;
drop policy if exists categories_write_manager on public.categories;
create policy categories_select_member on public.categories
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy categories_write_manager on public.categories
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- units
drop policy if exists units_select_member on public.units;
drop policy if exists units_write_manager on public.units;
create policy units_select_member on public.units
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy units_write_manager on public.units
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- product_unit_conversions
drop policy if exists product_unit_conversions_select_member on public.product_unit_conversions;
drop policy if exists product_unit_conversions_write_manager on public.product_unit_conversions;
create policy product_unit_conversions_select_member on public.product_unit_conversions
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_unit_conversions_write_manager on public.product_unit_conversions
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- products
drop policy if exists products_select_member on public.products;
drop policy if exists products_write_manager on public.products;
create policy products_select_member on public.products
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy products_write_manager on public.products
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- product_variants
drop policy if exists product_variants_select_member on public.product_variants;
drop policy if exists product_variants_write_manager on public.product_variants;
create policy product_variants_select_member on public.product_variants
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_variants_write_manager on public.product_variants
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- product_barcodes
drop policy if exists product_barcodes_select_member on public.product_barcodes;
drop policy if exists product_barcodes_write_manager on public.product_barcodes;
create policy product_barcodes_select_member on public.product_barcodes
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_barcodes_write_manager on public.product_barcodes
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- price_lists
drop policy if exists price_lists_select_member on public.price_lists;
drop policy if exists price_lists_write_manager on public.price_lists;
create policy price_lists_select_member on public.price_lists
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy price_lists_write_manager on public.price_lists
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- product_prices
drop policy if exists product_prices_select_member on public.product_prices;
drop policy if exists product_prices_write_manager on public.product_prices;
create policy product_prices_select_member on public.product_prices
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_prices_write_manager on public.product_prices
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- product_cost_history (read for members; writes should usually be service/RPC only)
drop policy if exists product_cost_history_select_member on public.product_cost_history;
drop policy if exists product_cost_history_insert_manager on public.product_cost_history;
create policy product_cost_history_select_member on public.product_cost_history
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_cost_history_insert_manager on public.product_cost_history
for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));

-- product_images
drop policy if exists product_images_select_member on public.product_images;
drop policy if exists product_images_write_manager on public.product_images;
create policy product_images_select_member on public.product_images
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_images_write_manager on public.product_images
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- product_bundles
drop policy if exists product_bundles_select_member on public.product_bundles;
drop policy if exists product_bundles_write_manager on public.product_bundles;
create policy product_bundles_select_member on public.product_bundles
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_bundles_write_manager on public.product_bundles
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- product_bundle_items
drop policy if exists product_bundle_items_select_member on public.product_bundle_items;
drop policy if exists product_bundle_items_write_manager on public.product_bundle_items;
create policy product_bundle_items_select_member on public.product_bundle_items
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy product_bundle_items_write_manager on public.product_bundle_items
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- warehouses
drop policy if exists warehouses_select_member on public.warehouses;
drop policy if exists warehouses_write_manager on public.warehouses;
create policy warehouses_select_member on public.warehouses
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy warehouses_write_manager on public.warehouses
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- stock_items (derived state; writes should normally happen via RPC/service)
drop policy if exists stock_items_select_member on public.stock_items;
drop policy if exists stock_items_write_manager on public.stock_items;
create policy stock_items_select_member on public.stock_items
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy stock_items_write_manager on public.stock_items
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- stock_movements (ledger: allow insert for managers now; updates/deletes should be restricted later)
drop policy if exists stock_movements_select_member on public.stock_movements;
drop policy if exists stock_movements_insert_manager on public.stock_movements;
drop policy if exists stock_movements_update_manager on public.stock_movements;
drop policy if exists stock_movements_delete_none on public.stock_movements;
create policy stock_movements_select_member on public.stock_movements
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy stock_movements_insert_manager on public.stock_movements
for insert to authenticated
with check (public.can_manage_tenant_settings(tenant_id));
-- No update/delete policies by default (append-only intent). Add only if explicitly required.

-- stock_batches
drop policy if exists stock_batches_select_member on public.stock_batches;
drop policy if exists stock_batches_write_manager on public.stock_batches;
create policy stock_batches_select_member on public.stock_batches
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy stock_batches_write_manager on public.stock_batches
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- stock_transfers
drop policy if exists stock_transfers_select_member on public.stock_transfers;
drop policy if exists stock_transfers_write_manager on public.stock_transfers;
create policy stock_transfers_select_member on public.stock_transfers
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy stock_transfers_write_manager on public.stock_transfers
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- stock_transfer_lines
drop policy if exists stock_transfer_lines_select_member on public.stock_transfer_lines;
drop policy if exists stock_transfer_lines_write_manager on public.stock_transfer_lines;
create policy stock_transfer_lines_select_member on public.stock_transfer_lines
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy stock_transfer_lines_write_manager on public.stock_transfer_lines
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- inventory_counts
drop policy if exists inventory_counts_select_member on public.inventory_counts;
drop policy if exists inventory_counts_write_manager on public.inventory_counts;
create policy inventory_counts_select_member on public.inventory_counts
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy inventory_counts_write_manager on public.inventory_counts
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- inventory_count_lines
drop policy if exists inventory_count_lines_select_member on public.inventory_count_lines;
drop policy if exists inventory_count_lines_write_manager on public.inventory_count_lines;
create policy inventory_count_lines_select_member on public.inventory_count_lines
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy inventory_count_lines_write_manager on public.inventory_count_lines
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

-- scale_barcode_rules
drop policy if exists scale_barcode_rules_select_member on public.scale_barcode_rules;
drop policy if exists scale_barcode_rules_write_manager on public.scale_barcode_rules;
create policy scale_barcode_rules_select_member on public.scale_barcode_rules
for select to authenticated
using (public.is_tenant_member(tenant_id));
create policy scale_barcode_rules_write_manager on public.scale_barcode_rules
for all to authenticated
using (public.can_manage_tenant_settings(tenant_id))
with check (public.can_manage_tenant_settings(tenant_id));

commit;

-- END DRAFT (review required before execution)
