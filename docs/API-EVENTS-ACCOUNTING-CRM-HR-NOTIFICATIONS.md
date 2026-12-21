# تَدبير (tadber) — عقود API/Events تفصيلية (Accounting / CRM / HR / Notifications) v1

> توثيق فقط. يكمل `docs/API-EVENTS-v1.md` بتفاصيل أوضح للخدمات المتبقية.  
> لا تنفيذ كود/DB بدون موافقة صريحة.

## 1) قواعد مشتركة (مؤكدة)

- كل طلب ضمن `tenant_id` مستخرج من JWT/السياق الموثوق (ليس من العميل فقط).
- `Idempotency-Key` إلزامي لأي POST ينشئ/يعتمد/يرحل عملية مالية أو حضور أو إرسال.
- الأحداث تستخدم envelope الموحد (`event_id`, `event_type`, `occurred_at`, `tenant_id`, `source`, `entity`, `payload`).
- المستهلكون idempotent عبر `inbox(event_id)`.

---

## 2) Accounting Service (تفصيلي)

### 2.1 API

| Method | Endpoint | الغرض | صلاحية |
|---|---|---|---|
| GET | `/accounting/accounts` | قائمة/شجرة الحسابات | `accounting.read` |
| POST | `/accounting/accounts` | إنشاء حساب | `accounting.write` |
| PATCH | `/accounting/accounts/{id}` | تعديل/إيقاف | `accounting.write` |
| POST | `/accounting/vouchers/receipt` | سند قبض | `accounting.write` |
| POST | `/accounting/vouchers/payment` | سند صرف | `accounting.write` |
| POST | `/accounting/journals` | قيد يدوي (مسودة/منشور) | `accounting.write` |
| POST | `/accounting/journals/{id}/post` | اعتماد قيد | `accounting.post` |
| POST | `/accounting/journals/{id}/reverse` | قيد عكسي | `accounting.reverse` |
| POST | `/accounting/opening-balances` | قيد افتتاحي | `accounting.write` |
| GET | `/accounting/reports/trial-balance` | ميزان مراجعة | `accounting.read` |
| GET | `/accounting/reports/general-ledger` | دفتر الأستاذ | `accounting.read` |
| GET | `/accounting/reports/income-statement` | قائمة الدخل | `accounting.read` |
| POST | `/accounting/periods/{id}/close` | إقفال فترة | `accounting.close_period` |

### 2.2 مثال: إنشاء سند قبض
```json
{
  "voucher_date": "2026-12-08",
  "branch_id": "uuid",
  "currency_code": "SYP",
  "exchange_rate": 1,
  "account_id": "cash_account_uuid",
  "party_type": "customer",
  "party_id": "uuid",
  "amount": 150000,
  "method_id": "cash",
  "reference_no": "RCV-00123",
  "description": "دفعة من العميل"
}
```

### 2.3 أحداث يصدرها/يستهلكها
- يستهلك: `pos.invoice.created`, `pos.return.created`, `inventory.movement.posted`, `hr.payroll.posted`.
- يصدر: `accounting.journal.posted`, `accounting.voucher.created`, `accounting.period.closed`.

**قاعدة:** عند استهلاك حدث بيع، ينشئ قيدًا idempotent بنفس `source_type=pos_invoice` و`source_id`.

> ملاحظة تنفيذ P4-B2: القيد الحالي في المخطط المطبّق يسمح بـ `pos` فقط، لذا يستخدم `accounting_process_event` القيمة `pos` مؤقتًا مع نفس `source_id`. توسيع القيد إلى `pos_invoice` مؤجل إلى migration لاحقة موافَق عليها؛ السلوك والـ idempotency لا يتغيران.

---

## 3) CRM Service (تفصيلي)

### 3.1 API

| Method | Endpoint | الغرض | صلاحية |
|---|---|---|---|
| GET/POST | `/crm/contacts` | جهات اتصال/عملاء CRM | `crm.read/write` |
| GET/POST | `/crm/leads` | فرص/عملاء محتملون | `crm.read/write` |
| PATCH | `/crm/leads/{id}/stage` | نقل مرحلة | `crm.write` |
| GET/POST | `/crm/tasks` | مهام | `crm.read/write` |
| PATCH | `/crm/tasks/{id}/complete` | إكمال مهمة | `crm.write` |
| GET/POST | `/crm/appointments` | مواعيد | `crm.read/write` |
| GET/POST | `/crm/quotes` | عروض أسعار | `crm.read/write` |
| POST | `/crm/quotes/{id}/convert-to-invoice` | تحويل لفاتورة (ينادي Core/POS API) | `crm.write` |
| GET/POST | `/crm/projects` | مشاريع | `crm.read/write` |
| GET/POST | `/crm/projects/{id}/tasks` | مهام مشروع | `crm.read/write` |

### 3.2 مثال: تحويل مرحلة Lead
```json
{
  "stage_id": "uuid",
  "note": "تم التواصل والعميل مهتم بعرض صبغات",
  "next_follow_up_at": "2026-12-10T09:00:00Z"
}
```

### 3.3 أحداث
- يصدر: `crm.lead.created`, `crm.lead.stage_changed`, `crm.task.created`, `crm.task.completed`, `crm.quote.accepted`, `crm.project.created`.
- يستهلك: `core.customer.upserted`, `pos.invoice.created` (لربط النشاط التجاري بالعميل).

---

## 4) HR Service (تفصيلي)

### 4.1 API

| Method | Endpoint | الغرض | صلاحية |
|---|---|---|---|
| GET/POST | `/hr/employees` | ملفات الموظفين | `hr.read/write` |
| GET/POST | `/hr/shifts` | ورديات | `hr.read/write` |
| POST | `/hr/schedules` | تعيين وردية | `hr.write` |
| POST | `/hr/attendance/check-in` | تسجيل حضور | `hr.attendance.write` |
| POST | `/hr/attendance/check-out` | تسجيل انصراف | `hr.attendance.write` |
| GET | `/hr/attendance/logs` | سجلات الحضور | `hr.read` |
| GET/POST | `/hr/leaves` | طلبات إجازة | `hr.read/write` |
| POST | `/hr/leaves/{id}/approve` | اعتماد إجازة | `hr.approve` |
| POST | `/hr/leaves/{id}/reject` | رفض إجازة | `hr.approve` |
| GET/POST | `/hr/payroll-runs` | مسير رواتب | `hr.payroll` |
| POST | `/hr/payroll-runs/{id}/approve` | اعتماد مسير | `hr.payroll` |
| POST | `/hr/payroll-runs/{id}/post` | ترحيل رواتب (يصدر حدث محاسبي) | `hr.payroll` |

### 4.2 مثال: Check-in QR
```json
{
  "employee_id": "uuid",
  "branch_id": "uuid",
  "method": "qr",
  "device_id": "branch-gate-01",
  "occurred_at": "2026-12-08T06:01:00Z",
  "source_ref": "qr_token_hash"
}
```

### 4.3 أحداث
- يصدر: `hr.employee.created`, `hr.attendance.checked_in`, `hr.attendance.checked_out`, `hr.leave.approved`, `hr.payroll.approved`, `hr.payroll.posted`.
- يستهلك: `core.user.linked` (اختياري)، `core.branch.updated`.

---

## 5) Notifications Service (تفصيلي)

### 5.1 API

| Method | Endpoint | الغرض | صلاحية |
|---|---|---|---|
| GET/POST | `/notifications/templates` | إدارة القوالب | `notifications.manage` |
| GET/POST | `/notifications/providers` | إعداد مزودي الإرسال | `notifications.manage` |
| GET/POST | `/notifications/subscriptions` | ربط حدث بقناة/قالب | `notifications.manage` |
| POST | `/notifications/test` | إرسال اختبار | `notifications.manage` |
| GET | `/notifications/logs` | سجل الإرسال | `notifications.read` |
| POST | `/notifications/jobs/{id}/retry` | إعادة محاولة | `notifications.manage` |
| POST | `/notifications/webhooks/{provider}` | استقبال callback من المزود | مزود/توقيع |

### 5.2 مثال: اشتراك حدث
```json
{
  "event_type": "inventory.stock.low",
  "channel": "whatsapp",
  "template_id": "uuid",
  "is_active": true,
  "conditions": {"branch_id": "uuid", "min_severity": "warning"}
}
```

### 5.3 أحداث
- يستهلك: معظم أحداث المجال (`pos.*`, `inventory.*`, `crm.*`, `hr.*`, `store.*`).
- يصدر: `notification.sent`, `notification.failed`, `notification.delivered` (عند توفر webhook).

## 6) سياسات الأمان الخاصة

- Accounting/HR: صلاحيات أدق + منع التعديل بعد الاعتماد إلا بإجراء عكسي.
- Notifications: لا تُسجل الأسرار؛ إخفاء بيانات المستلم الحساسة جزئيًا في الواجهة.
- Webhooks: التحقق من توقيع المزود + idempotency على `provider_message_id`.
- كل العمليات الحساسة تكتب Audit log (`who/when/what/before/after`). 