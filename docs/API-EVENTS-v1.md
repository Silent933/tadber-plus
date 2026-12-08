# تَدبير (tadber) — عقود API / Events v1 (تصميم أولي)

> توثيق فقط (لا تنفيذ). الهدف: تثبيت حدود التكامل بين النواة والخدمات الملحقة قبل البرمجة.  
> القاعدة: **لا وصول مباشر بين قواعد بيانات الخدمات**. التكامل فقط عبر API أو Events.

## 1) مبادئ عامة

- **Base URL (مثال):** `/api/v1`
- **Auth:** Bearer JWT (Supabase Auth مبدئيًا) + `tenant_id` وclaims صلاحيات.
- **Tenant isolation:** كل طلب يجب أن يُحل داخل tenant واحد فقط.
- **Idempotency:** إلزامي لعمليات الإنشاء/المزامنة الحساسة عبر `Idempotency-Key`.
- **Pagination:** `limit`, `cursor` (أو `page` مؤقتًا) + ترتيب ثابت.
- **Time:** ISO-8601 UTC.
- **Errors (شكل موحد):**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human readable message",
    "details": [{"field":"name","issue":"required"}],
    "trace_id": "..."
  }
}
```

## 2) الصلاحيات (RBAC) — نموذج

- `settings.read/update`
- `catalog.read/write/import`
- `inventory.read/write/adjust/approve`
- `pos.sell/discount/return/reprint/close_shift`
- `accounting.read/write/close_period`
- `hr.read/write/payroll`
- `crm.read/write`
- `notifications.read/manage`

كل endpoint يحدد الصلاحية المطلوبة. Audit log يسجل العمليات الحساسة.

## 3) Core API (مرجعيات وهوية)

### Auth/Context
- `GET /me` — المستخدم الحالي + الأدوار + الفروع المسموحة.
- `GET /tenants/current` — إعدادات المستأجر.

### Settings
- `GET/PUT /settings/profile` (لغة/منطقة/تنسيق).
- `GET/POST /settings/currencies`
- `GET/POST /settings/exchange-rates` (صرف يدوي؛ يسجل `rate_date`, `source_note`).
- `GET/POST /settings/taxes` (افتراضي Off).
- `GET/POST /settings/payment-methods` (تشمل شام كاش كنوع محلي قابل للتهيئة).
- `GET/POST /settings/sequences`

### Catalog
- `GET/POST /catalog/products`
- `GET/POST /catalog/products/{id}/variants`
- `GET/POST /catalog/barcodes`
- `GET/POST /catalog/price-lists`
- `POST /catalog/import` (CSV/Excel; job async)
- `GET /catalog/import/{job_id}`

### Parties
- `GET/POST /customers`
- `GET/POST /suppliers`

## 4) POS API

### Shifts
- `POST /pos/shifts/open`
- `POST /pos/shifts/{id}/close`
- `GET /pos/shifts/current`

### Sales (online mode / sync target)
- `POST /pos/invoices` (إنشاء فاتورة)
- `GET /pos/invoices/{id}`
- `POST /pos/invoices/{id}/void` (بصلاحية/سبب)
- `POST /pos/returns`

### Sync (مهم للـ Local-first)
- `POST /pos/sync/push` — يستقبل دفعة أحداث/عمليات من outbox.
- `GET /pos/sync/pull?cursor=...` — يعيد deltas (catalog/prices/taxes/settings/customers/stock policies).
- `POST /pos/sync/ack` — تأكيد استلام دفعة (اختياري حسب التصميم).

**Push request (مثال):**
```json
{
  "device_id": "pos-01",
  "events": [
    {
      "event_id": "01J...",
      "event_type": "pos.invoice.created",
      "occurred_at": "2026-12-08T10:00:00Z",
      "entity_type": "sales_invoice",
      "entity_id": "uuid",
      "payload": {"invoice": "..."}
    }
  ]
}
```

**Push response (مثال):**
```json
{
  "results": [
    {"event_id":"01J...","status":"accepted"},
    {"event_id":"01J...","status":"duplicate"}
  ],
  "next_cursor": "..."
}
```

## 5) Inventory API

- `GET/POST /inventory/warehouses`
- `GET /inventory/stock-items?warehouse_id=&q=`
- `POST /inventory/movements` (توريد/تسوية/تلف/صرف يدوي)
- `POST /inventory/transfers`
- `POST /inventory/counts` (جرد)
- `POST /inventory/counts/{id}/submit`
- `GET /inventory/expiry-alerts?days=30`

## 6) Accounting API (v1)

- `GET/POST /accounting/accounts` (دليل الحسابات)
- `POST /accounting/vouchers/receipt`
- `POST /accounting/vouchers/payment`
- `POST /accounting/journals`
- `POST /accounting/opening-balance`
- `GET /accounting/reports/trial-balance`
- `GET /accounting/reports/general-ledger`
- `GET /accounting/reports/income-statement`

## 7) CRM / HR / Notifications (حدود الخدمة)

### CRM Service (`crm_db`)
- `GET/POST /crm/leads`, `PATCH /crm/leads/{id}/stage`
- `GET/POST /crm/tasks`, `GET/POST /crm/appointments`
- `GET/POST /crm/projects`
- يستهلك أحداث: `core.customer.created`, `pos.invoice.created` (للربط)

### HR Service (`hr_db`)
- `GET/POST /hr/employees`
- `GET/POST /hr/shifts` (جداول الدوام)
- `POST /hr/attendance/check-in` (manual/qr/pin/device)
- `GET/POST /hr/leaves`
- `GET/POST /hr/payroll-runs`

### Notifications Service (`notify_db`)
- `POST /notifications/send` (داخلي/مقيد)
- `GET/POST /notifications/templates`
- `GET /notifications/logs`
- يستهلك أحداث من كل الخدمات (low-stock, expiry, order, sync-failed)

## 8) Event Catalog v1 (Domain Events)

### Envelope (موحد)
```json
{
  "event_id": "uuid-or-ulid",
  "event_type": "pos.invoice.created",
  "event_version": 1,
  "occurred_at": "2026-12-08T10:00:00Z",
  "tenant_id": "uuid",
  "branch_id": "uuid",
  "source": "pos-service",
  "correlation_id": "uuid",
  "idempotency_key": "same-as-event-id-or-operation-key",
  "entity": {"type":"sales_invoice","id":"uuid"},
  "payload": {}
}
```

### Core events
- `core.settings.updated`
- `core.currency.exchange_rate.upserted`
- `core.tax.updated`
- `core.payment_method.updated`
- `core.product.upserted`
- `core.product.price.updated`
- `core.customer.upserted`

### POS/Inventory events
- `pos.shift.opened` / `pos.shift.closed`
- `pos.invoice.created` / `pos.invoice.voided`
- `pos.return.created`
- `inventory.stock.movement.recorded`
- `inventory.stock.low`
- `inventory.batch.expiry_soon`

### CRM/HR events
- `crm.lead.created` / `crm.lead.stage_changed`
- `crm.task.created` / `crm.task.completed`
- `hr.employee.created`
- `hr.attendance.checked_in` / `hr.attendance.checked_out`
- `hr.payroll.posted`

### Storefront/Notifications events (لاحقًا/تكاملي)
- `store.order.created` / `store.order.updated`
- `notification.requested` / `notification.sent` / `notification.failed`

## 9) Outbox / Inbox / Idempotency

- كل خدمة تكتب event إلى `outbox` ضمن نفس معاملة DB المحلية (transactional outbox).
- ناشر الخلفية يرسل الأحداث مع retries + exponential backoff.
- المستهلك يسجل `event_id` في `inbox` ويهمل التكرار.
- أي `POST` مالي/مخزني يقبل `Idempotency-Key`.
- ترتيب المعالجة: حسب `occurred_at` مع سماح بإعادة ترتيب آمنة عبر `entity.version` أو `last_applied_event_at`.

## 10) Versioning & Compatibility

- API: `/v1`؛ تغييرات كاسرة -> `/v2`.
- Events: `event_version` داخل نفس النوع + توافق خلفي في payload.
- لا حذف حقول payload المستهلكة بدون فترة إهمال موثقة.

## 11) الحد الأدنى للمراقبة

- request logs + trace_id
- outbox lag / failed events
- sync push/pull success rate
- notification delivery status
- dead-letter queue للأحداث الفاشلة بعد محاولات

## 12) قرارات تحتاج تأكيد عند التنفيذ
- Supabase Realtime كإشارة فقط أم كقناة نقل أحداث أساسية (الموصى به: إشارة + pull).
- آلية توليد `server_invoice_no` (تسلسل مركزي لكل فرع/سنة).
- الحدود النهائية بين Core Accounting وPOS sales posting (direct write vs event projection).