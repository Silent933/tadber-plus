-- Tadber (tadber) - P2 Catalog storage + import draft (DRAFT ONLY / DO NOT APPLY)
-- -----------------------------------------------------------------------------
-- STATUS: DRAFT. DO NOT APPLY without explicit review/approval.
-- Purpose:
--   1) Storage bucket policies for product images (`product-images`).
--   2) Draft atomic RPC for CSV catalog import (products/prices) commit.
--
-- Assumptions / dependencies:
--   - P1 helper functions exist: public.is_tenant_member(uuid), public.can_manage_tenant_settings(uuid)
--   - P2 catalog tables exist (products, product_variants, product_prices, product_images, units, categories, price_lists)
--   - Storage bucket `product-images` exists (create via Supabase dashboard/SQL if needed):
--       insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true)
--       on conflict (id) do nothing;
--   - Object naming convention (enforced by app): <tenant_id>/<product_id>/<filename>
--   - This file is DRAFT ONLY. Review carefully before any execution.
-- -----------------------------------------------------------------------------

begin;

-- -----------------------------------------------------------------------------
-- Storage bucket (idempotent) - REVIEW: public bucket means objects are readable
-- by URL; access control is still enforced for write/manage operations below.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- Storage RLS policies (storage.objects)
-- Path convention: <tenant_id>/<product_id>/<filename>
-- Tenant is derived from the first path segment.
-- -----------------------------------------------------------------------------
drop policy if exists product_images_storage_select_member on storage.objects;
drop policy if exists product_images_storage_insert_manager on storage.objects;
drop policy if exists product_images_storage_update_manager on storage.objects;
drop policy if exists product_images_storage_delete_manager on storage.objects;

create policy product_images_storage_select_member
on storage.objects
for select
to authenticated
using (
  bucket_id = 'product-images'
  and public.is_tenant_member((storage.foldername(name))[1]::uuid)
);

create policy product_images_storage_insert_manager
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'product-images'
  and public.can_manage_tenant_settings((storage.foldername(name))[1]::uuid)
);

create policy product_images_storage_update_manager
on storage.objects
for update
to authenticated
using (
  bucket_id = 'product-images'
  and public.can_manage_tenant_settings((storage.foldername(name))[1]::uuid)
)
with check (
  bucket_id = 'product-images'
  and public.can_manage_tenant_settings((storage.foldername(name))[1]::uuid)
);

create policy product_images_storage_delete_manager
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'product-images'
  and public.can_manage_tenant_settings((storage.foldername(name))[1]::uuid)
);

-- -----------------------------------------------------------------------------
-- Draft atomic import RPC (products + optional default variant + optional price)
-- -----------------------------------------------------------------------------
-- Input row shape (jsonb array), each row:
-- {
--   "name_ar": "...", "name_en": "...", "type": "product|service|bundle",
--   "category_name": "...", "base_unit_code": "...",
--   "track_stock": true, "track_batches": false, "is_expirable": false,
--   "default_cost_method": "average|last",
--   "sku": "...", "barcode": "...",
--   "base_price": 12.5, "price_currency": "SYP", "price_list_name": "..."
-- }
--
-- Notes:
-- - Draft only: minimal validation; app should dry-run/validate before calling.
-- - Creates a default variant when sku/barcode/price provided or when product has no variants.
-- - Uses name/category/unit/price_list lookups by name/code within tenant.
-- - Not fully idempotent by natural key (no unique product natural key in schema draft).
--   Caller should avoid re-committing the same dry-run blindly.
-- -----------------------------------------------------------------------------
create or replace function public.import_catalog_rows_draft(
  p_tenant_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row jsonb;
  v_idx int := 0;
  v_inserted_products int := 0;
  v_inserted_variants int := 0;
  v_upserted_prices int := 0;
  v_errors jsonb := '[]'::jsonb;
  v_product_id uuid;
  v_variant_id uuid;
  v_category_id uuid;
  v_unit_id uuid;
  v_price_list_id uuid;
  v_name_ar text;
  v_type text;
  v_cost_method text;
  v_price numeric(18,4);
  v_currency char(3);
begin
  if not public.can_manage_tenant_settings(p_tenant_id) then
    raise exception 'not authorized';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows must be a json array';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_idx := v_idx + 1;
    begin
      v_name_ar := nullif(trim(coalesce(v_row->>'name_ar', '')), '');
      if v_name_ar is null then
        raise exception 'name_ar is required';
      end if;

      v_type := coalesce(nullif(trim(v_row->>'type'), ''), 'product');
      if v_type not in ('product','service','bundle') then
        raise exception 'invalid type';
      end if;

      v_cost_method := coalesce(nullif(trim(v_row->>'default_cost_method'), ''), 'average');
      if v_cost_method not in ('average','last') then
        raise exception 'invalid default_cost_method';
      end if;

      v_category_id := null;
      if nullif(trim(coalesce(v_row->>'category_name','')), '') is not null then
        select c.id into v_category_id
        from public.categories c
        where c.tenant_id = p_tenant_id and c.name_ar = trim(v_row->>'category_name')
        limit 1;
      end if;

      v_unit_id := null;
      if nullif(trim(coalesce(v_row->>'base_unit_code','')), '') is not null then
        select u.id into v_unit_id
        from public.units u
        where u.tenant_id = p_tenant_id and u.code = trim(v_row->>'base_unit_code')
        limit 1;
      end if;

      insert into public.products (
        tenant_id, category_id, type, name_ar, name_en, has_variants,
        track_stock, track_batches, is_expirable, base_unit_id, default_cost_method, is_active
      ) values (
        p_tenant_id,
        v_category_id,
        v_type,
        v_name_ar,
        nullif(trim(coalesce(v_row->>'name_en','')), ''),
        false,
        coalesce((v_row->>'track_stock')::boolean, true),
        coalesce((v_row->>'track_batches')::boolean, false),
        coalesce((v_row->>'is_expirable')::boolean, false),
        v_unit_id,
        v_cost_method,
        true
      ) returning id into v_product_id;
      v_inserted_products := v_inserted_products + 1;

      insert into public.product_variants (
        tenant_id, product_id, sku, name_ar, name_en, barcode_primary, cost_method, is_active, attributes_json
      ) values (
        p_tenant_id,
        v_product_id,
        nullif(trim(coalesce(v_row->>'sku','')), ''),
        v_name_ar,
        nullif(trim(coalesce(v_row->>'name_en','')), ''),
        nullif(trim(coalesce(v_row->>'barcode','')), ''),
        v_cost_method,
        true,
        '{}'::jsonb
      ) returning id into v_variant_id;
      v_inserted_variants := v_inserted_variants + 1;

      if nullif(trim(coalesce(v_row->>'base_price','')), '') is not null then
        v_price := (v_row->>'base_price')::numeric;
        if v_price < 0 then raise exception 'base_price must be >= 0'; end if;
        v_currency := upper(coalesce(nullif(trim(v_row->>'price_currency'), ''), 'SYP'))::char(3);

        v_price_list_id := null;
        if nullif(trim(coalesce(v_row->>'price_list_name','')), '') is not null then
          select pl.id into v_price_list_id
          from public.price_lists pl
          where pl.tenant_id = p_tenant_id and pl.name_ar = trim(v_row->>'price_list_name')
          limit 1;
        end if;

        if v_unit_id is null then
          raise exception 'base_unit_code is required when base_price is provided';
        end if;

        insert into public.product_prices (
          tenant_id, price_list_id, variant_id, unit_id, base_price, base_currency_code, is_active
        ) values (
          p_tenant_id, v_price_list_id, v_variant_id, v_unit_id, v_price, v_currency, true
        )
        on conflict (tenant_id, price_list_id, variant_id, unit_id)
        do update set base_price = excluded.base_price,
                      base_currency_code = excluded.base_currency_code,
                      is_active = true,
                      updated_at = now();
        v_upserted_prices := v_upserted_prices + 1;
      end if;

    exception when others then
      v_errors := v_errors || jsonb_build_object('index', v_idx, 'name_ar', v_row->>'name_ar', 'error', SQLERRM);
    end;
  end loop;

  return jsonb_build_object(
    'inserted_products', v_inserted_products,
    'inserted_variants', v_inserted_variants,
    'upserted_prices', v_upserted_prices,
    'errors', v_errors
  );
end;
$$;

revoke all on function public.import_catalog_rows_draft(uuid, jsonb) from public;
grant execute on function public.import_catalog_rows_draft(uuid, jsonb) to authenticated;

commit;

-- END DRAFT (review required before execution)
