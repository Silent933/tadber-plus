# تَدبير (tadber) — ERD أولي (Accounting / CRM / HR / Notifications) v0.1

> توثيق تصميم فقط. لا تنفيذ DB/migrations بدون موافقة صريحة.  
> يكمل: `docs/ERD-CORE-POS-INVENTORY.md` و`docs/ARCHITECTURE.md`.

## 1) قواعد مشتركة

- **عزل الخدمات:** كل خدمة لها DB مستقلة (Supabase project منفصل مفضل). لا FK عبر قواعد بيانات مختلفة.
- **المرجعيات المشتركة:** `tenant_id`, `branch_id`, `user_id`, `employee_id`, `customer_id`, `supplier_id`, `invoice_id`, `project_id` تُحفظ كـ UUID/ULID (مرجع منطقي).
- **حقول قياسية:** `id`, `tenant_id`, `created_at`, `updated_at`, `created_by`, `updated_by`, `deleted_at?` (soft delete حيث يلزم).
- **Audit:** الجداول الحساسة (مالية/رواتب/صلاحيات/حضور) لها سجل تدقيق append-only أو أحداث تدقيق.
- **Idempotency:** جداول استقبال أحداث/تكامل تحتوي `event_id` فريد + `processed_at`.

---

## 2) Accounting DB (`accounting_db`)

### 2.1 الهدف
دفتر محاسبي رسمي (سندات/قيود/تقارير) يستقبل تأثيرات المبيعات/المخزون/المصاريف عبر أحداث أو API موثوق.

### 2.2 الجداول

| الجدول | الحقول الأساسية (مختصر) | ملاحظات |
|---|---|---|
| `accounts` | id, tenant_id, parent_id?, code, name_ar, name_en, type(asset/liability/equity/revenue/expense), normal_balance(debit/credit), statement_type, currency_code?, cost_center_required, is_system, is_active | دليل حسابات شجري |
| `cost_centers` | id, tenant_id, branch_id?, parent_id?, code, name, is_active | مراكز تكلفة |
| `fiscal_periods` | id, tenant_id, name, start_date, end_date, status(open/closed/locked) | إقفال فترة |
| `journal_entries` | id, tenant_id, branch_id, period_id, entry_no, entry_date, source_type(manual/pos/purchase/payroll/adjustment/opening), source_id?, description, currency_code, exchange_rate, status(draft/posted/void), posted_at | قيد |
| `journal_lines` | id, entry_id, account_id, cost_center_id?, party_type?, party_id?, debit, credit, currency_amount?, note, line_no | يجب توازن المدين/الدائن |
| `vouchers` | id, tenant_id, branch_id, voucher_type(receipt/payment), voucher_no, voucher_date, account_id, counterparty_account_id?, party_type?, party_id?, amount, currency_code, exchange_rate, method_id?, reference_no, description, status | سند قبض/صرف |
| `voucher_lines` | id, voucher_id, account_id?, amount, note, line_no | تفاصيل/توزيع اختياري |
| `opening_balances` | id, tenant_id, period_id, account_id, party_type?, party_id?, debit, credit, note | قيد افتتاحي |
| `reconciliations` | id, tenant_id, account_id, period_start, period_end, statement_balance, book_balance, status | مطابقة |
| `reconciliation_items` | id, reconciliation_id, journal_line_id, match_status | |
| `accounting_documents` | id, tenant_id, entity_type, entity_id, file_url, file_name, uploaded_by | مرفقات |
| `accounting_event_inbox` | id, tenant_id, event_id, event_type, source, payload_json, received_at, processed_at, status, error | منع تكرار الأحداث |

### 2.3 قواعد محاسبية
- القيد المنشور (posted) لا يُعدل؛ يتم reversal/قيد عكسي.
- لا ترحيل داخل فترة مغلقة إلا بصلاحية خاصة وسياسة واضحة.
- تخزين مبلغ العملة الأصلي + سعر الصرف + مبلغ الأساس.
- `source_type/source_id` يربط القيد بمصدره (فاتورة POS/سند/مسير رواتب).

### 2.4 مؤشرات/فهارس
- `accounts(tenant_id, code)` unique.
- `journal_entries(tenant_id, entry_date, status)`.
- `journal_lines(entry_id)`, `journal_lines(account_id, tenant_id)`.
- `vouchers(tenant_id, voucher_type, voucher_date)`.
- `accounting_event_inbox(tenant_id, event_id)` unique.

---

## 3) CRM DB (`crm_db`)

### 3.1 الهدف
إدارة العملاء المحتملين، المتابعة، العروض، المشاريع/المهام، مع ربط مرجعي بعملاء/فواتير Core/POS.

### 3.2 الجداول

| الجدول | الحقول الأساسية (مختصر) | ملاحظات |
|---|---|---|
| `crm_contacts` | id, tenant_id, core_customer_id?, name, phone, email, company_name, type(lead/customer), source, status, owner_user_id, branch_id? | إسقاط/مرجع للعميل |
| `leads` | id, tenant_id, contact_id, pipeline_id, stage_id, title, expected_value, currency_code, status(open/won/lost), lost_reason?, next_follow_up_at | فرصة |
| `pipelines` | id, tenant_id, name, is_default | مراحل البيع |
| `pipeline_stages` | id, pipeline_id, name, order_no, is_closed | |
| `activities` | id, tenant_id, contact_id?, lead_id?, project_id?, type(call/whatsapp/email/sms/meeting/note), subject, body, due_at, done_at, owner_user_id, outcome | سجل متابعة |
| `tasks` | id, tenant_id, project_id?, lead_id?, contact_id?, title, description, assignee_user_id, due_at, priority, status(todo/doing/done/cancelled) | |
| `quotes` | id, tenant_id, quote_no, contact_id, lead_id?, currency_code, exchange_rate, subtotal, discount_total, tax_total, total, status(draft/sent/accepted/rejected/expired), valid_until | عرض سعر |
| `quote_lines` | id, quote_id, variant_id?, name_snapshot, qty, unit_price, discount, tax_amount, line_total | |
| `projects` | id, tenant_id, customer_id?, name, code, status(planned/active/on_hold/completed/cancelled), start_date, due_date, budget, manager_user_id, branch_id? | |
| `project_members` | project_id, user_id, role | |
| `project_notes` | id, project_id, note, created_by | |
| `crm_attachments` | id, tenant_id, entity_type, entity_id, file_url, file_name | |
| `crm_event_inbox` | id, tenant_id, event_id, event_type, payload_json, processed_at, status | |

### 3.3 قواعد CRM
- Core هو مصدر الحقيقة لهوية العميل الأساسية؛ CRM يحتفظ بـ projection/تفاصيل متابعة.
- تحويل Lead إلى Customer: ينشئ/يربط `core_customer_id` ثم يحتفظ بتاريخ التحويل.
- عرض السعر يتحول لفاتورة عبر API Core/POS (لا نسخ مالي مكرر بلا مرجع).

### 3.4 فهارس
- `crm_contacts(tenant_id, phone)`, `(tenant_id, core_customer_id)`.
- `leads(tenant_id, stage_id, status)`.
- `tasks(tenant_id, assignee_user_id, status, due_at)`.
- `crm_event_inbox(tenant_id, event_id)` unique.

---

## 4) HR DB (`hr_db`)

### 4.1 الهدف
إدارة الموظفين والدوام والحضور والإجازات والرواتب، مع دعم طرق حضور متعددة (يدوي/QR/PIN/بصمة مستقبلًا).

### 4.2 الجداول

| الجدول | الحقول الأساسية (مختصر) | ملاحظات |
|---|---|---|
| `employees` | id, tenant_id, user_id?, branch_id, employee_code, name, phone, email, job_title, hire_date, status(active/inactive), base_salary, currency_code | |
| `employment_contracts` | id, employee_id, contract_type, start_date, end_date?, salary_amount, allowances_json, deductions_json, status | |
| `work_shifts` | id, tenant_id, branch_id?, name, start_time, end_time, break_minutes, grace_minutes, working_days_json | وردية |
| `employee_schedules` | id, employee_id, shift_id, effective_from, effective_to? | |
| `attendance_logs` | id, tenant_id, employee_id, branch_id, clock_in_at, clock_out_at?, method(manual/qr/pin/biometric/device), device_id?, location_json?, source_ref?, status(valid/suspect/approved) | سجل خام |
| `attendance_days` | id, tenant_id, employee_id, work_date, scheduled_minutes, worked_minutes, late_minutes, overtime_minutes, status(present/absent/leave/partial) | تلخيص يومي |
| `leave_types` | id, tenant_id, name, is_paid, annual_quota | |
| `leave_requests` | id, tenant_id, employee_id, leave_type_id, start_date, end_date, days_count, reason, status(pending/approved/rejected/cancelled), approved_by? | |
| `payroll_runs` | id, tenant_id, period_month, branch_id?, status(draft/reviewed/approved/paid/void), total_gross, total_deductions, total_net, currency_code | مسير |
| `payroll_items` | id, payroll_run_id, employee_id, basic_salary, allowances_total, overtime_total, deductions_total, advances_total, net_salary, notes_json | |
| `employee_advances` | id, tenant_id, employee_id, amount, currency_code, advance_date, status, note | سلف |
| `hr_documents` | id, tenant_id, employee_id, doc_type, file_url, expires_at? | عقود/هوية |
| `attendance_devices` | id, tenant_id, branch_id?, type(qr/biometric/nfc), provider, name, config_json, status | إعداد جهاز |
| `hr_event_inbox` | id, tenant_id, event_id, event_type, payload_json, processed_at, status | |

### 4.3 قواعد HR
- `attendance_logs` هو مصدر الحقيقة للحضور الخام؛ `attendance_days` مادة تلخيصية قابلة لإعادة الحساب.
- البصمة/QR تُعامل كـ "مصدر إثبات" قابل للاستبدال (adapter).
- الرواتب المعتمدة تنشئ حدثًا محاسبيًا (`hr.payroll.approved/posted`) وليس كتابة مباشرة في accounting_db.
- بيانات الرواتب/العقود حساسة وتتطلب صلاحيات خاصة + Audit.

### 4.4 فهارس
- `employees(tenant_id, employee_code)` unique.
- `attendance_logs(tenant_id, employee_id, clock_in_at)`.
- `leave_requests(tenant_id, employee_id, status, start_date)`.
- `payroll_runs(tenant_id, period_month)` unique (حسب سياسة الفرع/الشركة).

---

## 5) Notifications DB (`notify_db`)

### 5.1 الهدف
إرسال إشعارات متعددة القنوات (WhatsApp/Email/SMS) مع قوالب، طوابير، إعادة محاولة، وتتبع الحالة.

### 5.2 الجداول

| الجدول | الحقول الأساسية (مختصر) | ملاحظات |
|---|---|---|
| `notification_templates` | id, tenant_id, code, channel(whatsapp/email/sms/in_app), name, language, subject?, body_template, variables_json, is_active | قوالب |
| `notification_providers` | id, tenant_id, channel, provider_name, config_json_encrypted_ref, is_default, status | إعداد مزود |
| `notification_subscriptions` | id, tenant_id, event_type, channel, template_id, is_active, conditions_json | ربط حدث بقالب |
| `notification_jobs` | id, tenant_id, event_id?, event_type, channel, template_id?, recipient_json, payload_json, priority, scheduled_at, status(pending/processing/sent/failed/cancelled), attempts, last_error | طابور |
| `notification_messages` | id, tenant_id, job_id, provider_id?, provider_message_id?, channel, to_address, rendered_subject?, rendered_body, status(sent/delivered/failed/unknown), sent_at, delivered_at?, error_json | سجل الإرسال |
| `notification_webhooks` | id, tenant_id, provider_name, raw_payload_json, signature_valid, received_at, processed_at | callbacks |
| `notification_event_inbox` | id, tenant_id, event_id, event_type, payload_json, processed_at, status | استهلاك أحداث |
| `notification_preferences` | id, tenant_id, user_id?, customer_id?, channel, event_type, enabled | opt-in/out |

### 5.3 قواعد الإشعارات
- إنشاء job يكون idempotent بالنسبة (`tenant_id`, `event_id`, `channel`, `template_id`).
- إعادة المحاولة backoff مع حد أقصى؛ بعدها dead-letter/log failed.
- تخزين الرسالة بعد render للتدقيق (مع حذر لعدم تخزين أسرار).
- احترام تفضيلات المستلم (خصوصًا تسويق/واتساب).

### 5.4 فهارس
- `notification_jobs(tenant_id, status, scheduled_at)`.
- `notification_jobs(tenant_id, event_id, channel, template_id)` unique (عند توفر event_id).
- `notification_messages(tenant_id, provider_message_id)`.
- `notification_event_inbox(tenant_id, event_id)` unique.

---

## 6) علاقات عبر الخدمات (منطقية)

| المصدر | الهدف | طريقة الربط |
|---|---|---|
| POS/Core | Accounting | أحداث `pos.invoice.created`, `inventory.movement.posted` -> قيود تلقائية |
| HR | Accounting | حدث `hr.payroll.posted` -> قيد رواتب |
| Core/CRM/Store | Notifications | أحداث المجال -> jobs |
| Core | CRM/HR | مرجع IDs (customer/user/employee/branch) |
| Devices/QR | HR Attendance | adapter يكتب `attendance_logs` |

## 7) قرارات مفتوحة
- هل Accounting ينشئ القيود تلقائيًا لكل فاتورة POS فورًا أم على دفعات؟
- سياسة الرواتب: شهري فقط أم يدعم أسبوعي/نصف شهري من v1؟
- CRM: هل عروض الأسعار تُخزن ككيان تجاري مستقل دائمًا أم تبقى مبسطة؟
- Notifications: مزود WhatsApp/SMS المعتمد في سوريا لاحقًا (يحدد adapter config). 
