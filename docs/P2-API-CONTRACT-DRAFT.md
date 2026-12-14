# P2 API Contract Draft (Catalog & Inventory)

> **Status:** Draft (documentation only). No API service implemented yet.  
> **Scope:** Web Admin + API service (P2)  
> **Depends on:** P1 Core (auth/tenant/users/roles/settings/audit)

## 1) Conventions

- Base URL: `/api/v1`
- Auth: Bearer JWT (Supabase Auth session token)
- Tenant context: derived from authenticated user profile/membership (not trusted from client except where explicitly validated server-side)
- Content-Type: `application/json`
- Idempotency: required for stock mutation endpoints via `Idempotency-Key` header
- Dates: ISO-8601 UTC
- Pagination: `limit` + `cursor` (preferred), fallback `page` only if needed

### Standard success envelope
```json
{ "data": ..., "meta": { "cursor": "...", "next_cursor": "..." } }
```

### Standard error envelope
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "...",
    "details": [],
    "trace_id": "..."
  }
}
```

## 2) RBAC (P2)

- `catalog.read`
- `catalog.create` / `catalog.update` / `catalog.archive`
- `catalog.import`
- `catalog.prices.manage`
- `catalog.units.manage`
- `catalog.bundles.manage`
- `catalog.images.manage`
- `inventory.read`
- `inventory.opening_balance.create`
- `inventory.adjust.create`
- `inventory.transfer.create` / `inventory.transfer.complete`
- `inventory.count.create` / `inventory.count.submit` / `inventory.count.approve`
- `inventory.negative_stock.override`

> P1 simplification currently maps broadly to Owner/Admin/Manager; P2 implementation should move toward granular permissions.

## 3) Catalog Endpoints

### Categories
- `GET /api/v1/catalog/categories?parent_id=&q=&is_active=`
- `POST /api/v1/catalog/categories`
- `PATCH /api/v1/catalog/categories/:id`

**POST body (example)**
```json
{ "name_ar":"صبغات شعر", "name_en":"Hair Color", "parent_id":null, "sort_order":10 }
```

### Products
- `GET /api/v1/catalog/products?q=&category_id=&type=&is_active=&barcode=&sku=&limit=&cursor=`
- `POST /api/v1/catalog/products`
- `GET /api/v1/catalog/products/:id`
- `PATCH /api/v1/catalog/products/:id`

**POST body (example)**
```json
{
  "type":"product",
  "name_ar":"صبغة لوريال",
  "name_en":"L'Oreal Color",
  "category_id":"...",
  "has_variants":true,
  "track_stock":true,
  "track_batches":true,
  "is_expirable":true,
  "default_cost_method":"average",
  "allow_negative_stock": null
}
```

### Variants
- `POST /api/v1/catalog/products/:productId/variants`
- `PATCH /api/v1/catalog/variants/:id`

```json
{ "sku":"LOR-6.1", "name_ar":"درجة 6.1", "attributes": {"shade":"6.1","brand":"L'Oreal"}, "cost_method":"average" }
```

### Barcodes
- `GET /api/v1/catalog/variants/:variantId/barcodes`
- `POST /api/v1/catalog/variants/:variantId/barcodes`
- `DELETE /api/v1/catalog/variants/:variantId/barcodes/:barcodeId`

```json
{ "barcode":"6291234567890", "barcode_type":"standard", "unit_id":null, "is_primary":true }
```

### Units & Conversions
- `GET /api/v1/catalog/units`
- `POST /api/v1/catalog/units`
- `GET /api/v1/catalog/products/:productId/unit-conversions`
- `PUT /api/v1/catalog/products/:productId/unit-conversions` (replace/set full list)

```json
{
  "items":[
    {"unit_id":"...pcs","to_base_factor":1,"is_base":true,"is_sell_unit":true,"is_purchase_unit":true},
    {"unit_id":"...box","to_base_factor":12,"is_base":false,"is_sell_unit":true,"is_purchase_unit":true}
  ]
}
```

### Price Lists / Prices (Base price + conversion)
- `GET /api/v1/catalog/price-lists`
- `POST /api/v1/catalog/price-lists`
- `GET /api/v1/catalog/variants/:variantId/prices`
- `PUT /api/v1/catalog/variants/:variantId/prices`

```json
{
  "items":[
    {"price_list_id":null,"unit_id":"...pcs","base_price":15000,"base_currency_code":"SYP","min_price":14000,"cost_price":11000}
  ]
}
```

### Product Images
- `POST /api/v1/catalog/products/:productId/images` (metadata after upload to Storage)
- `PATCH /api/v1/catalog/product-images/:id`
- `DELETE /api/v1/catalog/product-images/:id`

```json
{ "storage_path":"tenant-.../products/.../front.jpg", "public_url":null, "variant_id":null, "is_primary":true, "sort_order":0 }
```

### Bundles
- `GET /api/v1/catalog/products/:productId/bundle`
- `PUT /api/v1/catalog/products/:productId/bundle`

```json
{
  "bundle_variant_id":"...",
  "pricing_mode":"sum_components",
  "items":[
    {"component_variant_id":"...","unit_id":"...","quantity":1},
    {"component_variant_id":"...","unit_id":"...","quantity":2}
  ]
}
```

## 4) Inventory Endpoints

### Warehouses
- `GET /api/v1/inventory/warehouses`
- `POST /api/v1/inventory/warehouses`
- `PATCH /api/v1/inventory/warehouses/:id`

### Stock Items / Availability
- `GET /api/v1/inventory/stock-items?warehouse_id=&variant_id=&q=&low_stock=1&negative=1&limit=&cursor=`
- `GET /api/v1/inventory/stock-items/:variantId/summary` (per warehouse totals)

### Movements (Ledger)
- `GET /api/v1/inventory/movements?warehouse_id=&variant_id=&type=&from=&to=&limit=&cursor=`
- `POST /api/v1/inventory/movements/opening-balance`
- `POST /api/v1/inventory/movements/adjustment`
- `POST /api/v1/inventory/movements/damage-expiry`

**Opening balance (Idempotency-Key required)**
```json
{
  "warehouse_id":"...",
  "variant_id":"...",
  "batch": { "batch_no":"B-001", "expiry_date":"2027-01-31" },
  "unit_id":"...",
  "qty": 24,
  "unit_cost": 9500,
  "currency_code":"SYP",
  "note":"Opening stock"
}
```

**Adjustment (Idempotency-Key required)**
```json
{
  "warehouse_id":"...",
  "variant_id":"...",
  "batch_id": null,
  "qty_delta_in_base": -2,
  "reason":"Damaged item",
  "allow_negative_override": false
}
```

### Transfers
- `GET /api/v1/inventory/transfers`
- `POST /api/v1/inventory/transfers` (draft)
- `POST /api/v1/inventory/transfers/:id/submit`
- `POST /api/v1/inventory/transfers/:id/complete` (creates transfer_out/in movements)
- `POST /api/v1/inventory/transfers/:id/cancel`

### Inventory Counts
- `GET /api/v1/inventory/counts`
- `POST /api/v1/inventory/counts`
- `POST /api/v1/inventory/counts/:id/lines` (bulk upsert)
- `POST /api/v1/inventory/counts/:id/submit`
- `POST /api/v1/inventory/counts/:id/approve` (creates adjustment movements)
- `POST /api/v1/inventory/counts/:id/cancel`

### Batches / Expiry
- `GET /api/v1/inventory/batches?warehouse_id=&variant_id=&expiring_in_days=30&expired=1`

## 5) Scale Barcode Decode (Config + Utility Endpoint)

Because scale barcode formats vary, P2 stores configurable rules.

- `GET /api/v1/catalog/scale-barcode-rules`
- `POST /api/v1/catalog/scale-barcode-rules`
- `PATCH /api/v1/catalog/scale-barcode-rules/:id`
- `POST /api/v1/catalog/scale-barcode-rules/decode` (test utility)

```json
{
  "barcode":"2101234005678",
  "rule_id":"..."
}
```

**Response example**
```json
{
  "data": {
    "matched": true,
    "mode": "weight",
    "item_code":"01234",
    "weight_kg":0.567,
    "price": null
  }
}
```

## 6) CSV Import (Dry Run + Commit)

- `POST /api/v1/catalog/import/products/dry-run`
- `POST /api/v1/catalog/import/products/commit`
- `POST /api/v1/inventory/import/opening-stock/dry-run`
- `POST /api/v1/inventory/import/opening-stock/commit`

### CSV principles
- UTF-8 CSV
- Template download endpoint later (UI)
- Dry-run returns row-level errors and normalized preview
- Commit accepts a validated upload token / staged import ID

**Dry-run response (example)**
```json
{
  "data": {
    "import_id":"...",
    "total_rows": 120,
    "valid_rows": 117,
    "invalid_rows": 3,
    "errors":[
      {"row":12,"field":"barcode","code":"DUPLICATE_BARCODE","message":"Barcode already exists"}
    ]
  }
}
```

## 7) Domain Events (P2)

- `catalog.product.created|updated|archived`
- `catalog.variant.created|updated`
- `catalog.barcode.created|deleted`
- `catalog.price.updated`
- `catalog.bundle.updated`
- `inventory.movement.created`
- `inventory.negative_stock.override_used`
- `inventory.transfer.completed`
- `inventory.count.approved`
- `inventory.batch.expiry_soon` (job-generated later)

## 8) Error Codes (P2 specific)

- `DUPLICATE_BARCODE`
- `DUPLICATE_SKU`
- `INVALID_UNIT_CONVERSION`
- `NEGATIVE_STOCK_NOT_ALLOWED`
- `NEGATIVE_STOCK_OVERRIDE_REQUIRED`
- `INSUFFICIENT_PERMISSION`
- `BATCH_REQUIRED_FOR_PRODUCT`
- `INVALID_SCALE_BARCODE_RULE`
- `IMPORT_VALIDATION_FAILED`

## 9) Implementation Notes

- Stock mutations should be atomic (DB transaction / RPC) to update `stock_movements` + `stock_items` (+ `stock_batches`) together.
- Negative stock override must write an audit event with reason and actor.
- Product images upload flow: client uploads to Supabase Storage, API stores metadata row.
