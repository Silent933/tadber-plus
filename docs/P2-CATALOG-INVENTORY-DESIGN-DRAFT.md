# P2 — Catalog & Inventory (Design Draft)

> **الحالة:** مسودة تصميم (لا كود تنفيذي، لا DB migrations مُطبقة).  
> **التاريخ:** 2026-12-09  
> **آخر تحديث:** 2026-12-09 (تثبيت قرارات المستخدم)  
> **الهدف:** تجهيز تصميم تنفيذي لـ P2 (Catalog & Inventory) بعد P1، بدون أي تغيير على قاعدة البيانات قبل موافقة صريحة.

## 0) قرارات مثبتة (من المستخدم)

1. **تكلفة المخزون:** دعم الاثنين (`average` + `last`) مع جعل **Average Cost** هو الافتراضي/الأوضح في الواجهة والتقارير.
2. **الرصيد السالب:** **مسموح عند الحاجة**، لكن **الافتراضي ممنوع**. يُفعّل فقط حسب السياسة + صلاحية + سبب إلزامي + Audit. **لا يوجد حد أقصى** للسالب (حدود كمية اختيارية لاحقًا).
3. **الوحدات:** نسخة **متقدمة/معقدة** (وحدات متعددة وتحويلات) + صلاحيات مرتبطة.
4. **الدفعات/الصلاحية:** على مستوى **كل منتج** (قابل للتفعيل/التعطيل لكل منتج). بعض المنتجات بدون دفعة/صلاحية.
5. **باركود الميزان (وزن/سعر داخل الباركود):** مطلوب الآن ضمن P2. دعم صيغ مرنة قابلة للتهيئة (weight/price، prefix، طول الباركود، مواقع الحقول، الكسور، checksum إن وجد).
6. **استيراد CSV:** دعم شامل (كل الأعمدة الممكنة عمليًا) مع قالب/معاينة.
7. **صور المنتجات:** ضمن P2. التخزين المقترح: **Supabase Storage**.
8. **التسعير متعدد العملات:** **سعر أساس + تحويل** (وليس قوائم أسعار منفصلة لكل عملة كأساس).
9. **Bundles (حزم/تجميعات منتجات):** مطلوبة ضمن P2. التسعير الافتراضي المعتمد: **مجموع أسعار المكونات**.
10. **نطاق التنفيذ التقني:** Web Admin + **API service** (عقود/خدمة API من البداية).

### توضيح مهم: لماذا كان "الرصيد السالب" مقترحًا كممنوع سابقًا؟
كان ذلك **افتراض تصميمي محافظ** فقط (لتقليل أخطاء المخزون مثل بيع كمية غير موجودة فعليًا)، وليس قيدًا محاسبيًا. بعد قرارك:
- الافتراضي: **ممنوع**.
- عند الحاجة: يمكن السماح به بموجب سياسة + صلاحية `inventory.negative_stock.override` + سبب إلزامي.
- لا يوجد حد أقصى للسالب (لكن كل حالة تظهر بوضوح وتُسجّل في audit).
- ملاحظة: "مصاريف أكثر من المدخول" هذا غالبًا **أثر مالي/نقدي (Accounting/Cashflow)** وليس نفس مفهوم رصيد المخزون؛ التصميم سيسمح بالحالتين ضمن حدود كل وحدة (المخزون في P2، والأثر المالي الكامل في P4).

## 1) نطاق P2 (Scope)

### داخل النطاق (P2)
- إدارة الأصناف (Products/Services/Bundles) والبيانات الأساسية.
- المتغيرات (Variants) مثل اللون/الدرجة/الحجم (مهم لمستحضرات التجميل).
- الباركود (متعدد لكل متغير/وحدة) + SKU + دعم باركود الميزان (weight/price embedded).
- الوحدات والتحويلات المتقدمة (قطعة/علبة/كرتون...، بيع/شراء بوحدات مختلفة).
- التسعير بنموذج **سعر أساس + تحويل عملة** (مع دعم عروض/حد أدنى/تكلفة).
- ربط الضرائب بالأصناف (الضرائب نفسها مُدارة في P1 Settings).
- صور المنتجات (رفع/ربط/ترتيب صورة أساسية).
- المخزون متعدد المستودعات (On hand / Reserved / Available).
- حركات المخزون (Ledger) كمصدر حقيقة.
- الدُفعات وتواريخ الصلاحية (Batches/Expiry) لكل منتج قابل للتتبع بالدفعات (اختياري لكل منتج).
- عمليات مخزنية أساسية: رصيد افتتاحي، تعديل، تحويل بين مستودعات، جرد، إتلاف/منتهي صلاحية.
- تنبيهات حد أدنى للمخزون + قرب انتهاء الصلاحية (عرض/استعلام داخل P2).
- استيراد CSV شامل (منتجات/متغيرات/باركود/أسعار/مخزون افتتاحي/دفعات) مع dry-run ومعاينة أخطاء.
- حزم المنتجات (Bundles): تكوين الحزمة، تأثيرها على المخزون/السعر، وفك الحزمة منطقيًا عند البيع (تنفيذ البيع في P3 لكن النموذج في P2).

### خارج النطاق (ليس في P2)
- شاشة بيع POS كاملة (P3) — لكن P2 يجهز البيانات/الواجهات التي يحتاجها POS.
- ترحيل محاسبي تلقائي كامل (P4).
- مزامنة أوفلاين كاملة للأجهزة (P3) — P2 يراعي التصميم وidempotency.
- تكامل المتجر الإلكتروني (P8).
- محرك عروض ترويجية متقدم جدًا (يؤجل جزئيًا)، لكن أسعار/خصائص أساسية مدعومة.

## 2) الاعتماديات (Dependencies)

- P1 مكتمل وظيفيًا (Auth/Tenant/Branch/RBAC/Settings/Audit/RLS).
- الجداول المرجعية من P1 موجودة: `tenants`, `branches`, `users`, `roles`, `permissions`, `audit_logs`, `taxes`, `currencies`, `exchange_rates`.
- قرار P1-E: التحقق الوظيفي بعد RLS **مؤجل مؤقتًا** لكنه مطلوب قبل إغلاق الأساس نهائيًا.

## 3) المبادئ التصميمية (P2)

- **Multi-tenant by default:** كل جدول P2 يحتوي `tenant_id`.
- **UUID identifiers:** لا نعتمد على أرقام متسلسلة للكيانات الداخلية.
- **No hard delete** للبيانات المرجعية المرتبطة تاريخيًا؛ استخدام `is_active`/`archived_at`.
- **Ledger-first للمخزون:** `stock_movements` مصدر الحقيقة؛ `stock_items` لقطة مشتقة (تحديث ضمن transaction).
- **Idempotency:** أي عملية إنشاء/تعديل مخزون قابلة للتكرار الآمن عبر `idempotency_key`.
- **Auditability:** كل إنشاء/تعديل/تعديل مخزون/جرد/تحويل/استثناء سياسة يسجل `audit_logs`.
- **Configurable policy + RBAC:** السماح بالرصيد السالب/تجاوز حد أدنى/تعديل تكلفة يتم عبر سياسة + صلاحية.
- **Snapshot-ready:** تصميم يسمح بحفظ snapshot السعر/الاسم/الضريبة/الوحدة وقت البيع في P3.

## 4) نموذج البيانات المقترح (P2 Schema Draft)

> أسماء الجداول مقترحة ضمن `public` (نفس Core DB) مبدئيًا مع حدود وحدة واضحة. التنفيذ الفعلي يتطلب migration draft وموافقة صريحة.

### 4.1 Catalog

#### `categories`
- `id uuid pk`
- `tenant_id uuid fk -> tenants.id`
- `parent_id uuid nullable fk -> categories.id`
- `name_ar text not null`, `name_en text null`
- `is_active boolean default true`
- `sort_order int default 0`
- audit timestamps/actors

#### `products`
- `id uuid pk`
- `tenant_id uuid fk`
- `category_id uuid null fk -> categories.id`
- `type text check in ('product','service','bundle')`
- `name_ar text not null`, `name_en text null`
- `description text null`
- `has_variants boolean default false`
- `track_stock boolean default true`
- `track_batches boolean default false` (قابل للتفعيل لكل منتج)
- `is_expirable boolean default false`
- `base_unit_id uuid null fk -> units.id`
- `default_cost_method text default 'average' check in ('average','last')`
- `allow_negative_stock boolean null` (null = وراثة من إعدادات tenant/warehouse)
- `is_active boolean default true`
- audit fields

#### `product_variants`
- `id uuid pk`
- `tenant_id uuid fk`
- `product_id uuid fk -> products.id`
- `sku text null`
- `name_ar text null`, `name_en text null` (مثال: درجة 6.1)
- `attributes_json jsonb not null default '{}'` (color/shade/size...)
- `barcode_primary text null` (مرجعي؛ المرجع الأساسي جدول barcodes)
- `cost_method text null check in ('average','last')` (override اختياري)
- `min_stock_qty numeric(18,6) null`
- `is_active boolean default true`
- audit fields

#### `product_barcodes`
- `id uuid pk`
- `tenant_id uuid fk`
- `variant_id uuid fk -> product_variants.id`
- `unit_id uuid null fk -> units.id` (باركود خاص بوحدة معينة)
- `barcode text not null`
- `barcode_type text default 'standard' check in ('standard','scale_weight','scale_price')`
- `is_primary boolean default false`
- audit fields
- unique `(tenant_id, barcode)`

#### `units`
- `id uuid pk`, `tenant_id uuid fk`
- `name_ar text not null`, `name_en text null`
- `code text null` (pcs, box, carton, g, kg...)
- `is_active boolean default true`
- audit fields

#### `product_unit_conversions` (وحدات متقدمة)
- `id uuid pk`
- `tenant_id uuid fk`
- `product_id uuid fk -> products.id`
- `unit_id uuid fk -> units.id`
- `to_base_factor numeric(18,8) not null` (كم وحدة أساس تساوي هذه الوحدة)
- `is_base boolean default false`
- `is_sell_unit boolean default true`
- `is_purchase_unit boolean default true`
- `is_default_sell_unit boolean default false`
- `is_default_purchase_unit boolean default false`
- unique `(tenant_id, product_id, unit_id)`

#### `price_lists` (اختياري تنظيمي/شرائح)
- `id uuid pk`, `tenant_id uuid fk`
- `name_ar text not null`, `name_en text null`
- `is_default boolean default false`
- `is_active boolean default true`
- audit fields

#### `product_prices` (سعر أساس + تحويل عملة عند العرض/البيع)
- `id uuid pk`, `tenant_id uuid fk`
- `price_list_id uuid null fk -> price_lists.id` (للتجزئة/جملة مستقبلًا)
- `variant_id uuid fk -> product_variants.id`
- `unit_id uuid fk -> units.id`
- `base_price numeric(18,4) not null`
- `base_currency_code char(3) not null` (مرجع currencies في P1)
- `min_price numeric(18,4) null`
- `cost_price numeric(18,4) null` (اختياري مرجعي)
- `is_active boolean default true`
- audit fields
- unique `(tenant_id, price_list_id, variant_id, unit_id)`

#### `product_taxes`
- `tenant_id uuid fk`
- `variant_id uuid fk -> product_variants.id`
- `tax_id uuid fk -> taxes.id`
- `created_at timestamptz default now()`
- PK `(tenant_id, variant_id, tax_id)`

#### `product_images` (P2)
- `id uuid pk`, `tenant_id uuid fk`
- `product_id uuid fk -> products.id`
- `variant_id uuid null fk -> product_variants.id`
- `storage_path text not null`
- `url text null` (اختياري حسب التخزين)
- `alt_text text null`
- `sort_order int default 0`
- `is_primary boolean default false`
- audit fields

#### `product_bundles` (رأس إعدادات الحزمة)
- `id uuid pk`, `tenant_id uuid fk`
- `bundle_variant_id uuid fk -> product_variants.id` (variant يمثل الحزمة)
- `pricing_mode text default 'fixed_bundle_price' check in ('fixed_bundle_price','sum_components')`
- `is_active boolean default true`
- audit fields

#### `product_bundle_items`
- `id uuid pk`, `tenant_id uuid fk`
- `bundle_id uuid fk -> product_bundles.id`
- `component_variant_id uuid fk -> product_variants.id`
- `unit_id uuid null fk -> units.id`
- `quantity numeric(18,6) not null check (quantity > 0)`
- `sort_order int default 0`

### 4.2 Inventory

#### `warehouses`
- `id uuid pk`, `tenant_id uuid fk`
- `branch_id uuid null fk -> branches.id`
- `name_ar text not null`, `name_en text null`
- `code text null`
- `is_default boolean default false`
- `allow_negative_stock boolean null` (override)
- `is_active boolean default true`
- audit fields

#### `stock_items` (Snapshot / Projection)
- `id uuid pk`, `tenant_id uuid fk`
- `warehouse_id uuid fk -> warehouses.id`
- `variant_id uuid fk -> product_variants.id`
- `on_hand_qty numeric(18,6) not null default 0` (يمكن أن يصبح سالبًا إذا السياسة تسمح)
- `reserved_qty numeric(18,6) not null default 0`
- `available_qty numeric(18,6) generated or maintained` (on_hand - reserved)
- `avg_cost numeric(18,6) null`
- `last_cost numeric(18,6) null`
- `min_qty numeric(18,6) null`
- `max_qty numeric(18,6) null`
- `updated_at timestamptz`
- unique `(tenant_id, warehouse_id, variant_id)`

#### `stock_batches` (اختياري لكل منتج)
- `id uuid pk`, `tenant_id uuid fk`
- `warehouse_id uuid fk -> warehouses.id`
- `variant_id uuid fk -> product_variants.id`
- `batch_no text null`
- `manufactured_at date null`
- `expiry_date date null`
- `qty_on_hand numeric(18,6) not null default 0`
- `unit_cost numeric(18,6) null`
- `received_at date null`
- `is_active boolean default true`
- audit fields

#### `stock_movements` (Ledger — مصدر الحقيقة)
- `id uuid pk`, `tenant_id uuid fk`
- `branch_id uuid null fk -> branches.id`
- `warehouse_id uuid fk -> warehouses.id`
- `variant_id uuid fk -> product_variants.id`
- `batch_id uuid null fk -> stock_batches.id`
- `movement_type text check in ('opening','in','out','adjustment','transfer_in','transfer_out','return_in','return_out','damage','expired','bundle_out','bundle_in')`
- `qty numeric(18,6) not null` (موجبة دائمًا؛ الاتجاه من النوع)
- `unit_id uuid null fk -> units.id`
- `qty_in_base numeric(18,6) not null` (الكمية بعد التحويل لوحدة الأساس)
- `unit_cost numeric(18,6) null`
- `currency_code char(3) null`
- `reference_type text null`
- `reference_id uuid null`
- `idempotency_key text null`
- `occurred_at timestamptz not null default now()`
- `note text null`
- audit fields
- unique partial `(tenant_id, idempotency_key)` where idempotency_key not null

#### `inventory_counts` / `inventory_count_lines`
- كما في المسودة السابقة مع إضافة `unit_id`, `qty_in_base`, وحقول اعتماد/مراجعة.

#### `stock_transfers` / `stock_transfer_lines`
- كما في المسودة السابقة مع دعم `unit_id`, `qty_in_base`, حالات `draft/in_transit/completed/cancelled`.

#### `inventory_policies` (أو إعدادات ضمن tenant settings لاحقًا)
- `tenant_id uuid pk/fk`
- `default_allow_negative_stock boolean not null default false` (الافتراضي ممنوع؛ التفعيل بالصلاحية/السياسة)
- `negative_stock_requires_reason boolean default true`
- `negative_stock_requires_permission boolean default true`
- `track_batches_default boolean default false`
- `costing_method_default text default 'average'`

> ملاحظة: يمكن تنفيذ هذا كجزء من `tenants/settings` بدل جدول مستقل في migration draft النهائي.

## 5) قواعد العمل (Business Rules)

### الكتالوج
- لا يمكن حفظ باركود مكرر داخل نفس الـ tenant.
- SKU فريد داخل tenant (إن وُجد).
- المنتج غير القابل للتتبع مخزنيًا (`track_stock=false`) لا يُنشئ حركات مخزون إلزامية.
- `track_batches` يُفعّل لكل منتج على حدة؛ المنتجات غير المفعّل لها لا تُجبر على batch/expiry.
- bundles مطلوبة: تعريف مكونات الحزمة إلزامي، وسعر الحزمة إما ثابت أو مجموع المكونات (حسب إعداد الحزمة).

### الوحدات (نسخة متقدمة)
- لكل منتج وحدة أساس واحدة على الأقل.
- دعم وحدات بيع/شراء متعددة بمعامل تحويل إلى وحدة الأساس.
- الحركة المخزنية تُخزن الكمية الأصلية + الكمية بوحدة الأساس.
- الباركود يمكن أن يرتبط بوحدة محددة (مثلاً باركود للكرتون مختلف عن القطعة).

### المخزون والرصيد السالب
- أي تغيير مخزون يتم عبر حركة (`stock_movements`) مع تحديث `stock_items` داخل transaction.
- **الرصيد السالب مسموح** إذا كانت السياسة تسمح (tenant/warehouse/product) وللمستخدم صلاحية مناسبة.
- عند السماح بالرصيد السالب: سبب إلزامي + audit log + تنبيه واضح في UI.
- عند عدم السماح (حسب السياسة): يُرفض الإجراء برسالة واضحة.
- التحويل بين مستودعين ينتج حركتين مرتبطتين (out/in).
- الجرد المعتمد يولد حركات تسوية.

### التكاليف
- دعم `average` و`last` معًا.
- الافتراضي `average` للعرض/الحساب.
- تحديث `stock_items.avg_cost` و`last_cost` عند حركات الدخول/التكلفة.

### باركود الميزان
- دعم قراءة باركود الميزان (وزن/سعر مضمن) عبر إعداد rule لكل tenant/نقطة بيع (prefix, lengths, decimal precision).
- P2 يجهز نموذج البيانات والخدمة/الواجهة للإعداد والاختبار؛ الاستهلاك الفعلي وقت البيع يتكامل مع P3 POS.

## 6) واجهات API المقترحة (P2) — Web Admin + API Service

> العقد المستهدف REST JSON تحت `/api/v1` (خدمة API). واجهة الويب يمكن أن تستهلكه مباشرة أو عبر server actions وسيطة.

### Catalog
- CRUD categories/products/variants/units/conversions
- CRUD barcodes (يشمل scale rules metadata)
- CRUD prices (base price + currency)
- CRUD product images (upload metadata + storage path)
- CRUD bundles/items
- search endpoint يدعم barcode/sku/name/variant attributes

### Inventory
- warehouses CRUD
- stock items list + low stock + negative stock filter
- movements list/create (opening/adjustment/damage/expired)
- transfers create/submit/complete
- counts create/lines/submit/approve
- batches list/expiry alerts

### Import
- CSV templates (products, variants, prices, opening stock, batches)
- dry-run + commit endpoints

## 7) أحداث Domain Events (للتكامل لاحقًا)

- `catalog.product.*`, `catalog.variant.*`, `catalog.barcode.*`, `catalog.bundle.*`, `catalog.price.*`
- `inventory.movement.created`
- `inventory.stock.negative_allowed` (حدث تدقيقي مهم عند الاستثناء)
- `inventory.transfer.*`, `inventory.count.*`
- `inventory.batch.expiry_soon`

## 8) شاشات UI/UX المقترحة (Web Admin أولًا)

### Catalog
1. الأصناف (قائمة/بحث/فلاتر)
2. صفحة صنف (تبويبات: بيانات، متغيرات، وحدات، أسعار، باركود، ضرائب، صور، حزمة)
3. التصنيفات
4. الوحدات والتحويلات
5. الأسعار (تحرير سريع)
6. إعدادات باركود الميزان (اختبار decode)
7. استيراد CSV (معاينة/أخطاء/تأكيد)

### Inventory
1. المستودعات
2. أرصدة المخزون (يشمل negative/low stock)
3. حركات المخزون
4. رصيد افتتاحي
5. تعديل مخزون
6. التحويلات
7. الجرد
8. الدُفعات وتواريخ الصلاحية

### UX rules
- سبب إلزامي لأي تعديل/جرد/إتلاف/سماح برصيد سالب.
- إظهار الرصيد قبل/بعد العملية.
- تمييز بصري واضح للأرصدة السالبة والمنتهية الصلاحية.
- رسائل عربية واضحة.

## 9) الصلاحيات (RBAC) المقترحة لـ P2 (متقدمة)

- `catalog.read/create/update/archive/import`
- `catalog.bundles.manage`
- `catalog.images.manage`
- `catalog.prices.read/update`
- `catalog.units.manage`
- `inventory.read`
- `inventory.opening_balance.create`
- `inventory.adjust.create`
- `inventory.transfer.create/complete`
- `inventory.count.create/submit/approve`
- `inventory.negative_stock.override`
- `inventory.cost.view/update`

**مبدأ:** السماح بالرصيد السالب يحتاج سياسة + صلاحية (`inventory.negative_stock.override`) وليس مجرد زر متاح للجميع.

## 10) خطة الترحيل (Migration Plan) — بدون تنفيذ

عند الموافقة لاحقًا (مرحلة تنفيذ P2)، إنشاء migration draft جديدة مثل:
- `supabase/migrations/2026xxxxxx_catalog_inventory_p2.sql` (DRAFT أولًا)

**ترتيب مقترح:**
1. جداول catalog الأساسية + units/conversions
2. variants/barcodes/prices/taxes/images
3. bundles
4. warehouses/stock_items/batches/movements
5. transfers/counts
6. indexes + unique/partial constraints
7. RLS policies (لا تنفيذ بدون موافقة)
8. RPCs transaction-safe (opening/adjust/transfer/count approve/negative-stock override logging)

## 11) اختبارات القبول المقترحة (P2 Acceptance)

- P2-001 إنشاء منتج/variant/باركود/صورة بنجاح.
- P2-002 منع باركود مكرر داخل tenant.
- P2-003 وحدات متعددة مع تحويل صحيح لوحدة الأساس.
- P2-004 سعر أساس + تحويل عملة يظهر بشكل صحيح.
- P2-005 رصيد افتتاحي ينشئ حركة `opening`.
- P2-006 تعديل مخزون بسبب إلزامي ويحدث snapshot.
- P2-007 السماح برصيد سالب (مع صلاحية/سبب) يُسجل audit.
- P2-008 منع الرصيد السالب عندما السياسة تمنعه.
- P2-009 التحويل بين مستودعين ينشئ حركات مرتبطة.
- P2-010 الجرد المعتمد يولد تسويات.
- P2-011 منتج batch/expiry مفعّل يتطلب/يدعم الدفعة؛ منتج آخر بدون دفعات يعمل طبيعي.
- P2-012 باركود الميزان (وزن/سعر) يُفك بشكل صحيح حسب الإعداد.
- P2-013 bundles تُحسب مكوناتها وتؤثر على المخزون (عند التنفيذ التكامل مع البيع).
- P2-014 CSV import (dry-run) يعرض الأخطاء قبل الحفظ.
- P2-015 عزل tenant + RLS على جداول P2.

## 12) قرارات حُسمت (محدث)
- الرصيد السالب: **ممنوع افتراضيًا**، مسموح بالاستثناء حسب السياسة + صلاحية + سبب + Audit، و**بدون حد أقصى**.
- باركود الميزان: دعم **جميع الصيغ المرنة** عبر إعدادات (prefix/length/weight-or-price fields/decimals/checksum).
- صور المنتجات: **Supabase Storage**.
- Bundles: السعر الافتراضي **مجموع أسعار المكونات**.

### نقاط تنفيذ للتأكيد أثناء البرمجة (غير مانعة)
- أولوية السياسة عند التعارض: product > warehouse > branch > tenant.
- تثبيت أسماء أعمدة CSV النهائية في قوالب الاستيراد (لكن التغطية شاملة).

## 13) الخطوة التالية المقترحة (بعد هذه المسودة)

1. تثبيت الإجابات المتبقية (5 نقاط).
2. إعداد **P2 migration draft SQL** (مراجعة فقط، بدون تطبيق).
3. إعداد **P2 API contract تفصيلي** (OpenAPI-style doc) + **P2 UX flows/screens**.
4. تنفيذ P2 تدريجيًا: Catalog أولًا ثم Inventory ثم Bundles/Images/Scale barcode.

> تذكير: تم تأجيل P1-E functional verification بقرار المستخدم، لكنه يبقى مطلوبًا قبل إغلاق P1 نهائيًا.
