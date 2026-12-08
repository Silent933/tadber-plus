# تَدبير (tadber) — ERD أولي (Core / POS / Inventory) v0.1

> وثيقة تصميم أولية (توثيق فقط). لا تُنفذ كـ migration بدون موافقة صريحة.  
> الهدف: تثبيت الكيانات والعلاقات الأساسية قبل البدء البرمجي.

## 1) قواعد تصميم مشتركة

- كل جدول يحتوي: `tenant_id` (إلزامي)، `created_at`, `updated_at`, `created_by`, `updated_by` (حيث ينطبق).
- الجداول الحساسة ماليًا/مخزنيًا تضيف: `branch_id`, `source`, `audit_ref`.
- المعرفات: `uuid/ulid` (يدعم offline).
- لا حذف فعلي للسجلات المالية/المخزنية؛ استخدام `status`/`voided_at`/`reversal_*`.
- الأرقام المرجعية للعرض (`invoice_no`, `voucher_no`) منفصلة عن الـ UUID.
- التواريخ الزمنية UTC + تخزين timezone للفرع/المستأجر عند الحاجة.

## 2) Core ERD (الهوية والإعدادات والمرجعيات)

### 2.1 الجداول

| الجدول | الحقول الأساسية (مختصر) | ملاحظات |
|---|---|---|
| `tenants` | id, name_ar, name_en, default_currency, timezone, is_active | شركة/منشأة |
| `branches` | id, tenant_id, name, code, address, is_active | فرع |
| `users` | id, tenant_id, auth_user_id, name, phone, email, status | مرتبط بـ Supabase Auth |
| `roles` | id, tenant_id, name, scope_type | مدير/محاسب/كاشير... |
| `permissions` | id, code, module, action | كتالوج صلاحيات |
| `role_permissions` | role_id, permission_id | many-to-many |
| `user_roles` | user_id, role_id, branch_id? | نطاق الفرع اختياري |
| `currencies` | id, tenant_id, code, name, symbol, decimals, is_active | عملات مسموحة |
| `exchange_rates` | id, tenant_id, base_code, quote_code, rate, rate_date, source_note, created_by | صرف يدوي |
| `taxes` | id, tenant_id, name, rate_type(percent/fixed), rate_value, is_inclusive, is_active | افتراضي Off |
| `payment_methods` | id, tenant_id, name, type(cash/bank/transfer/cod/local_wallet/credit), config_json, is_active | شام كاش ضمن config |
| `sequences` | id, tenant_id, branch_id, doc_type, prefix, next_number, reset_policy | ترقيم فواتير/سندات |
| `audit_logs` | id, tenant_id, actor_user_id, action, entity_type, entity_id, before_json, after_json, ip/device | append-only |

### 2.2 العلاقات
- Tenant 1—N Branches/Users/Roles/Currencies/Taxes/PaymentMethods.
- Users N—N Roles عبر `user_roles`.
- Roles N—N Permissions.
- ExchangeRates تعتمد على عملات tenant (مرجع رمزي code أو FK حسب التنفيذ).

## 3) Catalog & Inventory ERD

### 3.1 الكتالوج

| الجدول | الحقول الأساسية | ملاحظات |
|---|---|---|
| `categories` | id, tenant_id, parent_id, name_ar, name_en, is_active | شجري |
| `products` | id, tenant_id, type(product/service/bundle), name_ar, name_en, category_id, has_variants, track_stock, default_unit_id, is_active | عام |
| `product_variants` | id, tenant_id, product_id, sku, name, attributes_json(color/shade/size), barcode_primary, cost_method | متغيرات |
| `product_barcodes` | id, tenant_id, variant_id, barcode, is_primary | متعدد |
| `units` | id, tenant_id, name, base_unit_id, factor | قطعة/علبة |
| `price_lists` | id, tenant_id, name, currency_code, is_default | جملة/تجزئة |
| `product_prices` | id, tenant_id, price_list_id, variant_id, unit_id, price, min_price | سعر بيع |
| `product_taxes` | tenant_id, variant_id, tax_id | ربط ضريبة بصنف |

### 3.2 المخزون

| الجدول | الحقول الأساسية | ملاحظات |
|---|---|---|
| `warehouses` | id, tenant_id, branch_id, name, is_default | مستودع |
| `stock_items` | id, tenant_id, warehouse_id, variant_id, on_hand_qty, reserved_qty, avg_cost | لقطة حالية |
| `stock_batches` | id, tenant_id, warehouse_id, variant_id, batch_no, expiry_date, qty_on_hand, cost | صلاحية/دفعات |
| `stock_movements` | id, tenant_id, warehouse_id, variant_id, batch_id?, movement_type(in/out/adjust/transfer), qty, unit_cost, ref_type, ref_id, occurred_at | دفتر حركة (ledger) |
| `inventory_counts` | id, tenant_id, warehouse_id, status, counted_at | جرد |
| `inventory_count_lines` | id, count_id, variant_id, batch_id?, expected_qty, counted_qty, diff_qty | تفاصيل جرد |
| `stock_transfers` | id, tenant_id, from_warehouse_id, to_warehouse_id, status | تحويل |
| `stock_transfer_lines` | id, transfer_id, variant_id, batch_id?, qty | |

### 3.3 العلاقات
- Product 1—N Variants 1—N Barcodes/Prices.
- Warehouse 1—N StockItems/StockMovements/Batches.
- InventoryCount 1—N CountLines.
- StockTransfer 1—N TransferLines.
- `stock_movements` هو مصدر الحقيقة للحركة؛ `stock_items` لقطة مشتقة.

## 4) POS ERD (مبيعات أوفلاين)

### 4.1 الجداول

| الجدول | الحقول الأساسية | ملاحظات |
|---|---|---|
| `pos_terminals` | id, tenant_id, branch_id, code, name, device_id, is_active | جهاز/نقطة |
| `pos_shifts` | id, tenant_id, branch_id, terminal_id, cashier_user_id, opened_at, closed_at, opening_cash, closing_cash, status | وردية |
| `sales_invoices` | id, tenant_id, branch_id, terminal_id, shift_id, local_invoice_no, server_invoice_no?, customer_id?, currency_code, exchange_rate, subtotal, discount_total, tax_total, total, status | رأس الفاتورة |
| `sales_invoice_lines` | id, invoice_id, variant_id, batch_id?, qty, unit_price, discount, tax_amount, line_total, price_snapshot_json | سطر |
| `payments` | id, tenant_id, invoice_id, method_id, amount, currency_code, exchange_rate, reference_no?, paid_at | دفعات متعددة |
| `sales_returns` | id, tenant_id, branch_id, original_invoice_id, local_return_no, reason, total, status | مرتجع |
| `sales_return_lines` | id, return_id, invoice_line_id, variant_id, qty, amount | |
| `sync_outbox` | id, tenant_id, device_id, event_id, event_type, entity_type, entity_id, payload_json, status, retries, next_retry_at | للـ offline |
| `sync_inbox` | id, tenant_id, device_id, event_id, source, payload_json, processed_at | منع تكرار |
| `sync_state` | tenant_id, device_id, last_pulled_cursor, last_pushed_at | |

### 4.2 قواعد POS مهمة
- الفاتورة تحفظ `exchange_rate` ولقطات السعر/الضريبة وقت البيع.
- `invoice_uuid` = المعرف النهائي؛ الأرقام المحلية/الخادمية للعرض.
- المرتجع مرتبط بفاتورة أصلية وسطور أصلية.
- البيع ينشئ حركة مخزون `out`؛ المرتجع `in`.

## 5) علاقات عبور الخدمات (Cross-service references)

- Core يمتلك: tenants, branches, users, settings, products/customers المرجعية.
- POS يمتلك: invoices/payments/shifts محليًا ومرجعيًا تشغيليًا.
- HR/CRM/Storefront/Notifications تستخدم IDs مشتركة (`tenant_id`, `user_id`, `customer_id`, `product_id`) بدون FK عبر قواعد بيانات منفصلة.
- التكامل يتم بـ Events/API وليس joins cross-db.

## 6) فهارس مقترحة (أدنى حد)

- `products(tenant_id, is_active)`, `product_barcodes(tenant_id, barcode)` UNIQUE per tenant.
- `sales_invoices(tenant_id, branch_id, created_at)`, `(tenant_id, local_invoice_no)`.
- `stock_movements(tenant_id, warehouse_id, variant_id, occurred_at)`.
- `audit_logs(tenant_id, entity_type, entity_id, created_at)`.
- `sync_outbox(tenant_id, device_id, status, next_retry_at)`.

## 7) قرارات مفتوحة (قبل migration)
- هل العملاء/الموردون في Core فقط أم نسخ read-model في POS؟
- سياسة تكلفة المخزون v1: `average_cost` أو `last_cost` (مبدئي: متوسط بسيط).
- مستوى عزل Supabase فعليًا: مشاريع منفصلة لكل خدمة (مفضل) أم فصل منطقي مؤقت.
- هل التسعير يدعم ضريبة شاملة/غير شاملة لكل فرع؟