# تَدبير (tadber) — المعمارية المقترحة (v0.1)

> **حالة الوثيقة:** تخطيط معماري مبدئي (لا تنفيذ). أي قرار نهائي مؤثر يُثبت هنا قبل البناء.  
> **الهدف:** نظام شامل متعدد الدول، Local-first لـ POS، قابل للتوسع، مع فصل خدمات وقواعد بيانات.

## 1) المبادئ المعمارية

- **Modular Monolith + Modular Services:** تبدأ النواة كوحدة منظمة (modular) لتسريع v1، مع حدود نطاق واضحة تسمح بفصل الخدمات لاحقًا دون إعادة كتابة.
- **قاعدة بيانات منفصلة لكل خدمة ملحقة:** Core DB مستقلة، وكل خدمة ملحقة (POS/HR/CRM/Storefront/Notifications) لها DB مستقلة. الربط عبر API/Events فقط.
- **Local-first للعمليات اليومية:** البيع/الجرد/الفواتير يجب أن تعمل على DB محلية ثم تُزامن.
- **Event-driven integration:** الأحداث مجال الأعمال (Domain Events) مع Outbox وIdempotency.
- **Multi-tenant by design:** كل سجل يحمل `tenant_id` (+ `branch_id` حيث يلزم) مع RLS/سياسات وصول.
- **Security by default:** أقل صلاحية، أسرار خارج الكود، Audit log شامل.
- **Low resource usage:** delta sync، batching، فهارس، تجنب full reload.

## 2) خريطة الخدمات

| الخدمة | المسؤولية | DB | ملاحظات |
|---|---|---|---|
| Core | الهوية، الإعدادات، الشركات/الفروع، الكتالوج، المحاسبة، العملاء/الموردون، المخزون المرجعي | `core_db` | مصدر الحقيقة للإعدادات والمرجعيات. |
| POS | جلسات الكاشير، السلة، البيع، المرتجع، الإقفال، الطباعة، الطابور المحلي | `pos_db` + local DB | Local-first. |
| HR | موظفون، دوام، ورديات، إجازات، رواتب، طرق حضور | `hr_db` | مستقلة؛ تدعم QR/بصمة لاحقًا. |
| CRM/Projects | Leads، عملاء، مهام، مواعيد، عروض، مشاريع | `crm_db` | مرتبطة بالعميل/الفاتورة عبر IDs. |
| Notifications | قوالب، إرسال WhatsApp/Email/SMS، سجلات، retries | `notify_db` | مستهلك أحداث. |
| Storefront (لاحقًا) | متجر، طلبات، دفع، جلسات عملاء | `store_db` | مزامنة شبه لحظية deltas. |

## 3) خيار Supabase (مبدئي) وكيف نحقق "DB منفصلة"

> Supabase مبدئي حسب قرار المالك. يجب الحفاظ على العزل.

**الخيار الموصى به (أقوى عزل):** مشروع Supabase منفصل لكل خدمة (Core/POS/HR/CRM/Notifications/Storefront).
- إيجابيات: عزل فعلي، صلاحيات/مفاتيح منفصلة، فشل خدمة لا يوقف الأخرى، قابلية توسع مستقلة.
- سلبيات: إدارة أكثر.

**خيار مؤقت (MVP مبكر فقط):** مشروع Supabase واحد مع قواعد بيانات/سكيما منفصلة منطقياً (`core`, `pos`, `hr`...) وحسابات خدمة منفصلة.
- يجب توثيقه كدين تقني مؤقت، وخطة انتقال لمشاريع منفصلة.

**مكونات Supabase المحتملة:**
- Auth: هوية مركزية (SSO) للمستخدمين.
- Postgres: البيانات.
- RLS: عزل tenant.
- Realtime: إشعارات/تحديثات خفيفة (لا لنقل جداول كاملة).
- Storage: صور الأصناف/مرفقات (بسلال/سياسات منفصلة).
- Edge Functions: webhooks، معالجة أحداث، تكاملات.

## 4) نموذج الهوية والربط

### المعرفات المشتركة (Global IDs)
- `tenant_id` (إلزامي لكل سجل).
- `branch_id`, `warehouse_id`, `pos_id`.
- `user_id`, `employee_id`.
- `customer_id`, `supplier_id`.
- `product_id`, `variant_id`.
- `invoice_id`, `payment_id`, `order_id`, `project_id`.
- `correlation_id`, `event_id`, `sync_id`.

**قاعدة:** IDs تكون UUID/ULID (تدعم الإنشاء offline بدون تصادم).

### المصادقة
- SSO مركزي (Supabase Auth / JWT).
- الـ JWT يحمل: `sub(user_id)`, `tenant_id`, `roles/claims`, `branch_scope` (حسب التصميم).
- الخدمات الملحقة تتحقق من التوقيع وتطبق صلاحياتها.

## 5) عقود التكامل (API / Events)

### API (متزامن)
يستخدم لـ:
- تسجيل الدخول/الصلاحيات.
- جلب مرجعيات مطلوبة للعمل (العملات، الضرائب، طرق الدفع، الأصناف).
- إنشاء عمليات تحتاج تحقق فوري.

**قواعد API:**
- Versioned: `/v1/...`
- Pagination + filtering.
- Idempotency-Key لعمليات الإنشاء الحساسة.
- أخطاء موحدة (code/message/details).

### Events (غير متزامن)
يستخدم لـ: المزامنة، الإشعارات، التكامل بين الخدمات.

**نموذج حدث (مثال):**
```json
{
  "event_id": "uuid",
  "event_type": "pos.invoice.created",
  "tenant_id": "...",
  "branch_id": "...",
  "occurred_at": "2026-01-01T10:00:00Z",
  "source": "pos",
  "entity_id": "invoice_id",
  "version": 1,
  "payload": { }
}
```

**أحداث مقترحة:**
- Core: `catalog.product.updated`, `price.changed`, `customer.updated`, `settings.tax.updated`.
- POS: `pos.invoice.created`, `pos.invoice.returned`, `pos.shift.closed`, `inventory.stock.adjusted`.
- HR: `hr.employee.created`, `hr.attendance.checked_in`, `hr.payroll.posted`.
- Storefront: `store.order.created`, `store.order.cancelled`.
- Notifications: `notification.sent`, `notification.failed`.

## 6) حدود الملكية (Source of Truth)

| البيانات | المصدر (Owner) | المستهلكون |
|---|---|---|
| الإعدادات، العملات، الضرائب، طرق الدفع | Core | POS/HR/CRM/Store/Notifications |
| الكتالوج والأسعار | Core | POS/Store |
| المخزون المرجعي | Core (مع أحداث من POS/Store) | POS/Store/Reports |
| فاتورة POS | POS | Core accounting projection/Notifications |
| موظف/دوام/راتب | HR | Core (مرجع مستخدم/تكلفة اختياري) |
| Lead/مشروع/مهمة | CRM | Notifications/Core refs |
| الطلب الإلكتروني | Storefront | POS/Core inventory/Notifications |
| سجل الإرسال | Notifications | لوحات المراقبة |

## 7) التصميم الداخلي للنواة (Core Modules)

- `identity`: tenants, branches, users, roles, permissions.
- `settings`: currencies, exchange rates, taxes, payment methods, sequences, templates.
- `catalog`: products, variants, barcodes, categories, units, prices.
- `parties`: customers, suppliers, contacts.
- `inventory`: warehouses, stock ledger, batches/expiry, adjustments.
- `accounting`: chart of accounts, journals, vouchers, invoices, periods.
- `audit`: immutable audit events.
- `integration`: outbox/inbox, webhooks, connectors.

## 8) الصلاحيات والتدقيق

### RBAC (أمثلة)
- POS: فتح وردية، بيع، خصم، مرتجع، إعادة طباعة، إقفال وردية.
- المخزون: عرض تكلفة، تعديل سعر، تسوية جرد، اعتماد توريد.
- المحاسبة: إنشاء سند، تعديل قيد، إقفال فترة، رؤية تقارير مالية.
- HR: رؤية الرواتب، اعتماد إجازة، تعديل دوام.
- الإعدادات: إدارة مستخدمين، العملات، الضرائب، القوالب.

### Audit log (إلزامي)
- `who`, `when`, `tenant`, `branch`, `device/session`.
- `action`, `entity_type`, `entity_id`.
- `before/after` (أو diff).
- لا تعديل/حذف لسجل التدقيق.

## 9) الأداء والموارد

- فهارس على: `tenant_id`, `branch_id`, `created_at`, `barcode`, `sku`, `phone`, `invoice_no`.
- بحث محلي في POS (SQLite/IndexedDB حسب المنصة).
- Pagination لجميع القوائم.
- عدم تحميل صور/تقارير ثقيلة افتراضيًا.
- أرشفة/ضغط للسجلات القديمة.

## 10) تحسينات مقترحة على الخدمات

### POS
- شاشة بيع لمس كبيرة + اختصارات لوحة مفاتيح.
- بيع سريع (Quick keys) لأصناف مستحضرات التجميل الأكثر مبيعًا.
- خصومات/عروض/كوبونات بسيطة.
- Park/Hold invoice.
- إقفال وردية Z-report/X-report.

### المخزون
- دفعات/صلاحية/تنبيه قرب الانتهاء/حظر بيع منتهي.
- اقتراح إعادة الطلب (min stock).
- جرد بالباركود.
- تتبع تكلفة (متوسط/آخر تكلفة).

### المحاسبة
- إقفال فترة.
- تسوية فروقات صرف بسيطة.
- مرفقات الفواتير.
- تنبيه مصروفات شاذة (لاحقًا).

### CRM/Projects
- Pipeline مراحل Lead.
- تذكيرات متابعة.
- تحويل عرض سعر إلى فاتورة.
- ربط محادثة واتساب/سجل اتصال.

### HR
- طرق حضور متعددة (يدوي/QR/PIN/بصمة مستقبلًا).
- ورديات مرنة.
- مسير رواتب مبسط + سلف/خصومات.
- موافقات إجازة.

### Notifications
- Template variables.
- Queue + retry + dead-letter.
- quiet hours.
- سجل تسليم وحالة.

## 11) مخاطر وقرارات مفتوحة

- تأكيد Supabase: مشاريع منفصلة لكل خدمة أم عزل منطقي مؤقت؟
- آلية إنشاء أرقام الفواتير offline بدون تصادم (مذكورة في SYNC-OFFLINE).
- مزود SMS/WhatsApp المحلي (سوريا) لاحقًا.
- جهاز الحضور: QR أولاً أم بصمة.
- اعتماد سياسة تكلفة المخزون (متوسط/آخر تكلفة) في v1.