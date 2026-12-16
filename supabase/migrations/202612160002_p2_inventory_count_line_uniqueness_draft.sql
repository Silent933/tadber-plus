-- DRAFT ONLY - DO NOT APPLY without explicit approval
-- P2 follow-up: prevent duplicate inventory count lines per (count_id, variant_id, batch)
-- Notes:
-- - inventory_count_lines has no unique constraint in 202612090000_p2_catalog_inventory_schema_draft.sql
-- - Web/API currently do best-effort dedupe when batch_id is null; this enforces it in DB.
-- - Review existing data for duplicates before applying.

begin;

-- one line per variant when batch is not used
create unique index if not exists uq_inventory_count_lines_no_batch
  on public.inventory_count_lines(tenant_id, count_id, variant_id)
  where batch_id is null;

-- one line per variant+batch when batch is used
create unique index if not exists uq_inventory_count_lines_with_batch
  on public.inventory_count_lines(tenant_id, count_id, variant_id, batch_id)
  where batch_id is not null;

commit;
