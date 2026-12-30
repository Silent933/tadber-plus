import crypto from "node:crypto";
import { CloudError } from "./cloud.js";
import { logActivity } from "./audit.js";
import { transaction } from "./db.js";
import {
  ensureLinkSchema, closedAccountingPeriod, postAccountingForEvent, enqueueNotificationForEvent,
  enqueueModuleSyncEvent, enqueueOutboxEvent, consumeStockBatches, recordLocalSale,
} from "./links.js";

const nowIso = () => new Date().toISOString();
const rid = (p) => `${p}_${crypto.randomUUID()}`;
const num = (v) => Number(v ?? 0) || 0;

// Common fields added to every module table.
const BASE_COLS = `id text primary key, tenant_id text, created_at text not null, updated_at text`;

function colDef(f) {
  const type = f.type === "bool" || f.type === "number" ? "numeric" : "text";
  return `${f.key} ${type}${f.default !== undefined && f.default !== null ? ` default ${typeof f.default === "boolean" ? (f.default ? 1 : 0) : f.default}` : ""}`;
}

export const MODULES = [
  // ---------- Catalog ----------
  {
    id: "catalog.products", group: "catalog", title: "المنتجات والأصناف", table: "local_variants",
    role: "any", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "اسم الصنف", type: "text", required: true },
      { key: "product_name", label: "اسم المنتج", type: "text" },
      { key: "category_name", label: "التصنيف", type: "text" },
      { key: "unit_name", label: "الوحدة", type: "text" },
      { key: "sku", label: "SKU", type: "text" },
      { key: "barcode", label: "الباركود", type: "text" },
      { key: "pricing_mode", label: "وضع التسعير", type: "select", options: ["fixed", "fx"], default: "fixed" },
      { key: "price", label: "سعر البيع (ثابت/أساس)", type: "number", default: 0 },
      { key: "currency_code", label: "عملة السعر/الأساس", type: "text" },
      { key: "fx_price", label: "سعر الأساس المرتبط بالصرف (مثل 1 USD)", type: "number", default: 0 },
      { key: "fx_currency", label: "عملة الأساس (USD مثلاً)", type: "text" },
      { key: "rounding_rule", label: "التقريب", type: "select", options: ["", "nearest_1", "nearest_5", "nearest_10", "nearest_50", "nearest_100", "ceil_1", "floor_1", "none"] },
      { key: "cost", label: "التكلفة", type: "number", default: 0 },
      { key: "min_qty", label: "حد أدنى", type: "number", default: 0 },
      { key: "max_qty", label: "حد أقصى", type: "number", default: 0 },
      { key: "is_active", label: "نشط", type: "bool", default: true },
    ],
    columns: ["name", "sku", "barcode", "pricing_mode", "price", "currency_code", "fx_price", "fx_currency", "cost", "min_qty", "is_active"],
  },
  {
    id: "catalog.categories", group: "catalog", title: "التصنيفات", table: "local_categories",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "parent_name", label: "التصنيف الأب", type: "text" },
      { key: "is_active", label: "نشط", type: "bool", default: true },
    ],
    columns: ["name", "parent_name", "is_active"],
  },
  {
    id: "catalog.units", group: "catalog", title: "وحدات القياس", table: "local_units",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "symbol", label: "الرمز", type: "text" },
      { key: "is_active", label: "نشط", type: "bool", default: true },
    ],
    columns: ["name", "symbol", "is_active"],
  },
  {
    id: "catalog.price-lists", group: "catalog", title: "قوائم الأسعار", table: "local_price_lists",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "اسم القائمة", type: "text", required: true },
      { key: "currency_code", label: "العملة", type: "text" },
      { key: "discount_percent", label: "خصم %", type: "number", default: 0 },
      { key: "is_active", label: "نشطة", type: "bool", default: true },
    ],
    columns: ["name", "currency_code", "discount_percent", "is_active"],
  },
  {
    id: "catalog.scale-barcode-rules", group: "catalog", title: "قواعد باركود الميزان", table: "local_scale_rules",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "prefix", label: "البادئة", type: "text" },
      { key: "weight_digits", label: "خانات الوزن", type: "number", default: 5 },
      { key: "price_digits", label: "خانات السعر", type: "number", default: 5 },
      { key: "is_active", label: "نشطة", type: "bool", default: true },
    ],
    columns: ["name", "prefix", "weight_digits", "price_digits", "is_active"],
  },

  // ---------- Inventory ----------
  {
    id: "inventory.warehouses", group: "inventory", title: "المستودعات", table: "local_warehouses",
    role: "any", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "code", label: "الرمز", type: "text" },
      { key: "is_default", label: "افتراضي", type: "bool", default: false },
      { key: "allow_negative_stock", label: "السمح بالرصيد السالب", type: "bool", default: false },
      { key: "is_active", label: "نشط", type: "bool", default: true },
    ],
    columns: ["name", "code", "is_default", "allow_negative_stock", "is_active"],
  },
  {
    id: "inventory.stock", group: "inventory", title: "أرصدة المخزون", role: "any", readOnly: true,
    columns: ["warehouse", "name", "sku", "on_hand_qty", "min_qty", "avg_cost", "updated_at"],
  },
  {
    id: "inventory.movements", group: "inventory", title: "حركات المخزون", table: "local_stock_movements",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["occurred_at", "movement_type", "warehouse", "name", "qty", "unit_cost", "reference_type", "note"],
  },
  {
    id: "inventory.transfers", group: "inventory", title: "تحويلات المستودعات", table: "local_stock_transfers",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["reference_no", "from_warehouse", "to_warehouse", "variant", "qty", "status", "created_at"],
  },
  {
    id: "inventory.counts", group: "inventory", title: "الجرد", table: "local_inventory_counts",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["warehouse", "variant", "expected_qty", "counted_qty", "difference_qty", "status", "created_at"],
  },
  {
    id: "inventory.batches", group: "inventory", title: "الدفعات وتواريخ الصلاحية", table: "local_stock_batches",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "warehouse_id", label: "المستودع", type: "warehouse", required: true },
      { key: "variant_id", label: "الصنف", type: "variant", required: true },
      { key: "batch_no", label: "رقم الدفعة", type: "text", required: true },
      { key: "expiry_date", label: "تاريخ الانتهاء", type: "date" },
      { key: "qty", label: "الكمية", type: "number", default: 0 },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
    columns: ["batch_no", "warehouse", "variant", "expiry_date", "qty", "note"],
  },

  // ---------- Accounting ----------
  {
    id: "accounting.accounts", group: "accounting", title: "شجرة الحسابات", table: "local_accounts",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "code", label: "الرمز", type: "text", required: true },
      { key: "name", label: "اسم الحساب", type: "text", required: true },
      { key: "type", label: "النوع", type: "select", options: ["asset", "liability", "equity", "revenue", "expense"] },
      { key: "normal_balance", label: "الرصيد الطبيعي", type: "select", options: ["debit", "credit"] },
      { key: "parent_id", label: "الحساب الأب", type: "text" },
      { key: "balance", label: "الرصيد", type: "number", default: 0 },
      { key: "is_active", label: "نشط", type: "bool", default: true },
    ],
    columns: ["code", "name", "type", "normal_balance", "balance", "is_active"],
  },
  {
    id: "accounting.periods", group: "accounting", title: "الفترات المالية", table: "local_accounting_periods",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "start_date", label: "من", type: "date" },
      { key: "end_date", label: "إلى", type: "date" },
      { key: "status", label: "الحالة", type: "select", options: ["open", "closed"], default: "open" },
    ],
    columns: ["name", "start_date", "end_date", "status"],
  },
  {
    id: "accounting.vouchers", group: "accounting", title: "سندات القبض والدفع", table: "local_vouchers",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["no", "type", "voucher_date", "account", "amount", "description", "created_at"],
  },
  {
    id: "accounting.journals", group: "accounting", title: "القيود اليومية", table: "local_journal_entries",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["no", "entry_date", "description", "debit", "credit", "status"],
  },
  {
    id: "accounting.reports", group: "accounting", title: "التقارير المالية", role: "manager", readOnly: true,
    columns: ["code", "name", "type", "balance"],
  },
  {
    id: "accounting.auto-posting", group: "accounting", title: "قواعد الترحيل التلقائي", table: "local_auto_posting_rules",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "trigger_type", label: "الحدث", type: "select", options: ["pos.sale", "pos.return", "inventory.adjustment", "hr.payroll"] },
      { key: "debit_account_id", label: "حساب مدين", type: "account" },
      { key: "credit_account_id", label: "حساب دائن", type: "account" },
      { key: "currency_code", label: "العملة (اختياري)" },
      { key: "is_active", label: "نشطة", type: "bool", default: true },
    ],
    columns: ["name", "trigger_type", "debit_account_id", "credit_account_id", "currency_code", "is_active"],
  },

  // ---------- Purchases / Payables (local-first) ----------
  {
    id: "purchases.suppliers", group: "purchases", title: "الموردون", table: "local_suppliers",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "اسم المورد", type: "text", required: true },
      { key: "phone", label: "الهاتف", type: "text" },
      { key: "email", label: "البريد الإلكتروني", type: "text" },
      { key: "company", label: "الشركة", type: "text" },
      { key: "opening_balance", label: "رصيد افتتاحي مستحق", type: "number", default: 0 },
      { key: "is_active", label: "نشط", type: "bool", default: true },
    ],
    columns: ["name", "phone", "company", "opening_balance", "is_active"],
  },
  {
    id: "purchases.bills", group: "purchases", title: "فواتير الموردين / المشتريات", table: "local_supplier_bills",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "no", label: "رقم الفاتورة", type: "text" },
      { key: "supplier_id", label: "المورد", type: "supplier", required: true },
      { key: "bill_date", label: "تاريخ الفاتورة", type: "date" },
      { key: "due_date", label: "تاريخ الاستحقاق", type: "date" },
      { key: "total", label: "الإجمالي", type: "number", required: true },
      { key: "currency_code", label: "العملة" },
      { key: "notes", label: "ملاحظات", type: "text" },
    ],
    columns: ["no", "supplier", "bill_date", "due_date", "total", "currency_code", "notes"],
  },
  {
    id: "purchases.payments", group: "purchases", title: "سداد الموردين", table: "local_supplier_payments",
    role: "manager", writeRole: "manager", editable: false,
    fields: [
      { key: "no", label: "رقم السند", type: "text" },
      { key: "supplier_id", label: "المورد", type: "supplier" },
      { key: "bill_id", label: "الفاتورة (اختياري)", type: "bill" },
      { key: "payment_date", label: "تاريخ السداد", type: "date" },
      { key: "amount", label: "المبلغ", type: "number" },
      { key: "method_name", label: "طريقة الدفع", type: "text" },
      { key: "notes", label: "ملاحظات", type: "text" },
    ],
    columns: ["no", "supplier", "bill", "payment_date", "amount", "method_name", "notes"],
  },

  // ---------- CRM ----------
  {
    id: "crm.contacts", group: "crm", title: "جهات الاتصال والعملاء", table: "local_crm_contacts",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "phone", label: "الهاتف", type: "text" },
      { key: "email", label: "البريد", type: "text" },
      { key: "company", label: "الشركة", type: "text" },
      { key: "type", label: "النوع", type: "select", options: ["customer", "supplier", "lead", "other"], default: "customer" },
      { key: "balance", label: "الرصيد", type: "number", default: 0 },
      { key: "notes", label: "ملاحظات", type: "textarea" },
    ],
    columns: ["name", "phone", "company", "type", "balance"],
  },
  {
    id: "crm.leads", group: "crm", title: "الفرص والمراحل", table: "local_crm_leads",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "title", label: "العنوان", type: "text", required: true },
      { key: "contact_id", label: "جهة الاتصال", type: "text" },
      { key: "stage", label: "المرحلة", type: "select", options: ["new", "contacted", "qualified", "proposal", "won", "lost"], default: "new" },
      { key: "expected_value", label: "القيمة المتوقعة", type: "number", default: 0 },
      { key: "currency_code", label: "العملة", type: "text" },
      { key: "next_follow_up_at", label: "المتابعة القادمة", type: "date" },
      { key: "status", label: "الحالة", type: "select", options: ["open", "closed"], default: "open" },
    ],
    columns: ["title", "stage", "expected_value", "currency_code", "next_follow_up_at", "status"],
  },
  {
    id: "crm.tasks", group: "crm", title: "المهام", table: "local_crm_tasks",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "title", label: "المهمة", type: "text", required: true },
      { key: "contact_id", label: "جهة الاتصال", type: "text" },
      { key: "due_at", label: "التاريخ", type: "date" },
      { key: "priority", label: "الأولوية", type: "select", options: ["low", "medium", "high"], default: "medium" },
      { key: "status", label: "الحالة", type: "select", options: ["todo", "in_progress", "done"], default: "todo" },
    ],
    columns: ["title", "due_at", "priority", "status"],
  },
  {
    id: "crm.activities", group: "crm", title: "سجل الأنشطة", table: "local_crm_activities",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "contact_id", label: "جهة الاتصال", type: "text" },
      { key: "kind", label: "النوع", type: "select", options: ["call", "message", "meeting", "note"] },
      { key: "body", label: "التفاصيل", type: "textarea", required: true },
      { key: "occurred_at", label: "التاريخ", type: "date" },
    ],
    columns: ["kind", "contact", "body", "occurred_at", "created_at"],
  },
  {
    id: "crm.appointments", group: "crm", title: "المواعيد", table: "local_crm_appointments",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "title", label: "العنوان", type: "text", required: true },
      { key: "contact_id", label: "جهة الاتصال", type: "text" },
      { key: "starts_at", label: "التاريخ/الوقت", type: "text" },
      { key: "status", label: "الحالة", type: "select", options: ["scheduled", "done", "cancelled"], default: "scheduled" },
    ],
    columns: ["title", "contact", "starts_at", "status"],
  },
  {
    id: "crm.quotes", group: "crm", title: "عروض الأسعار", table: "local_crm_quotes",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "no", label: "الرقم", type: "text" },
      { key: "contact_id", label: "جهة الاتصال", type: "text" },
      { key: "amount", label: "المبلغ", type: "number", default: 0 },
      { key: "currency_code", label: "العملة", type: "text" },
      { key: "status", label: "الحالة", type: "select", options: ["draft", "sent", "accepted", "rejected"], default: "draft" },
      { key: "notes", label: "ملاحظات", type: "textarea" },
    ],
    columns: ["no", "contact", "amount", "currency_code", "status"],
  },
  {
    id: "crm.projects", group: "crm", title: "المشاريع", table: "local_crm_projects",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "contact_id", label: "العميل", type: "text" },
      { key: "status", label: "الحالة", type: "select", options: ["planned", "active", "on_hold", "done"], default: "planned" },
      { key: "budget", label: "الميزانية", type: "number", default: 0 },
      { key: "start_date", label: "البداية", type: "date" },
      { key: "end_date", label: "النهاية", type: "date" },
    ],
    columns: ["name", "contact", "status", "budget", "start_date", "end_date"],
  },
  {
    id: "crm.attachments", group: "crm", title: "المرفقات", table: "local_crm_attachments",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "entity_type", label: "الكيان", type: "text" },
      { key: "entity_id", label: "معرّف الكيان", type: "text" },
      { key: "notes", label: "ملاحظات", type: "text" },
    ],
    columns: ["name", "entity_type", "entity_id", "notes", "created_at"],
  },

  // ---------- HR ----------
  {
    id: "hr.employees", group: "hr", title: "الموظفون والعقود", table: "local_hr_employees",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "employee_code", label: "الرقم الوظيفي", type: "text" },
      { key: "full_name", label: "الاسم الكامل", type: "text", required: true },
      { key: "phone", label: "الهاتف", type: "text" },
      { key: "job_title", label: "المسمى الوظيفي", type: "text" },
      { key: "hire_date", label: "تاريخ التوظيف", type: "date" },
      { key: "base_salary", label: "الراتب الأساسي", type: "number", default: 0 },
      { key: "currency_code", label: "العملة", type: "text" },
      { key: "status", label: "الحالة", type: "select", options: ["active", "inactive", "on_leave"], default: "active" },
    ],
    columns: ["employee_code", "full_name", "job_title", "phone", "base_salary", "status"],
  },
  {
    id: "hr.shifts", group: "hr", title: "الورديات والجداول", table: "local_hr_work_shifts",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "start_time", label: "البداية", type: "text" },
      { key: "end_time", label: "النهاية", type: "text" },
      { key: "is_active", label: "نشطة", type: "bool", default: true },
    ],
    columns: ["name", "start_time", "end_time", "is_active"],
  },
  {
    id: "hr.attendance", group: "hr", title: "الحضور والانصراف", table: "local_hr_attendance_logs",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["employee", "method", "clock_in_at", "clock_out_at", "note", "created_at"],
  },
  {
    id: "hr.leaves", group: "hr", title: "الإجازات", table: "local_hr_leave_requests",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "employee_id", label: "الموظف", type: "text", required: true },
      { key: "leave_type", label: "النوع", type: "select", options: ["annual", "sick", "unpaid", "other"], default: "annual" },
      { key: "start_date", label: "من", type: "date" },
      { key: "end_date", label: "إلى", type: "date" },
      { key: "status", label: "الحالة", type: "select", options: ["pending", "approved", "rejected"], default: "pending" },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
    columns: ["employee", "leave_type", "start_date", "end_date", "status"],
  },
  {
    id: "hr.advances", group: "hr", title: "السلف", table: "local_hr_advances",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "employee_id", label: "الموظف", type: "text", required: true },
      { key: "amount", label: "المبلغ", type: "number", required: true },
      { key: "currency_code", label: "العملة", type: "text" },
      { key: "note", label: "السبب", type: "text" },
      { key: "status", label: "الحالة", type: "select", options: ["pending", "approved", "repaid"], default: "pending" },
    ],
    columns: ["employee", "amount", "currency_code", "status", "created_at"],
  },
  {
    id: "hr.documents", group: "hr", title: "الوثائق", table: "local_hr_documents",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "employee_id", label: "الموظف", type: "text", required: true },
      { key: "name", label: "اسم الوثيقة", type: "text", required: true },
      { key: "notes", label: "ملاحظات", type: "text" },
    ],
    columns: ["employee", "name", "notes", "created_at"],
  },
  {
    id: "hr.payroll", group: "hr", title: "الرواتب", table: "local_hr_payroll_runs",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["period", "employee", "base_salary", "bonus", "deduction", "net", "status", "created_at"],
  },

  // ---------- Notifications (local queue; no external provider calls) ----------
  {
    id: "notifications.templates", group: "notifications", title: "قوالب الإشعارات", table: "local_notification_templates",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "code", label: "الرمز", type: "text", required: true },
      { key: "channel", label: "القناة", type: "select", options: ["whatsapp", "email", "sms"], default: "whatsapp" },
      { key: "body", label: "النص", type: "textarea", required: true },
      { key: "event_type", label: "نوع الحدث (اختياري)" },
      { key: "is_active", label: "نشطة", type: "bool", default: true },
    ],
    columns: ["code", "event_type", "channel", "body", "is_active"],
  },
  {
    id: "notifications.providers", group: "notifications", title: "مزودو الإرسال", table: "local_notification_providers",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "channel", label: "القناة", type: "select", options: ["whatsapp", "email", "sms"] },
      { key: "is_active", label: "نشط", type: "bool", default: false },
    ],
    columns: ["name", "channel", "is_active"],
  },
  {
    id: "notifications.subscriptions", group: "notifications", title: "الاشتراكات", table: "local_notification_subscriptions",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "contact", label: "الجهة", type: "text", required: true },
      { key: "channel", label: "القناة", type: "select", options: ["whatsapp", "email", "sms"] },
      { key: "event_type", label: "الحدث", type: "text" },
      { key: "is_active", label: "نشط", type: "bool", default: true },
    ],
    columns: ["contact", "channel", "event_type", "is_active"],
  },
  {
    id: "notifications.jobs", group: "notifications", title: "طابور الإشعارات", table: "local_notification_jobs",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "template_code", label: "القالب", type: "text" },
      { key: "recipient", label: "المستلم", type: "text", required: true },
      { key: "channel", label: "القناة", type: "text" },
      { key: "status", label: "الحالة", type: "select", options: ["queued", "sent", "failed"], default: "queued" },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
    columns: ["template_code", "recipient", "channel", "status", "created_at"],
  },
  {
    id: "notifications.logs", group: "notifications", title: "سجل الإرسال", table: "local_notification_logs",
    role: "manager", writeRole: "manager", editable: false,
    columns: ["recipient", "channel", "status", "note", "created_at"],
  },
  {
    id: "notifications.webhooks", group: "notifications", title: "Webhooks", table: "local_notification_webhooks",
    role: "manager", writeRole: "manager", editable: true,
    fields: [
      { key: "name", label: "الاسم", type: "text", required: true },
      { key: "event_type", label: "الحدث", type: "text" },
      { key: "is_active", label: "نشط", type: "bool", default: false },
    ],
    columns: ["name", "event_type", "is_active", "created_at"],
  },
];

export const MODULE_MAP = new Map(MODULES.map((m) => [m.id, m]));

export const ACTIONS = [
  {
    id: "inventory.opening", group: "inventory", title: "رصيد افتتاحي",
    fields: [
      { key: "warehouse_id", label: "المستودع", type: "warehouse", required: true },
      { key: "variant_id", label: "الصنف", type: "variant", required: true },
      { key: "qty", label: "الكمية", type: "number", required: true },
      { key: "unit_cost", label: "التكلفة", type: "number", default: 0 },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
  },
  {
    id: "inventory.adjust", group: "inventory", title: "تسوية / جرد سريع",
    fields: [
      { key: "warehouse_id", label: "المستودع", type: "warehouse", required: true },
      { key: "variant_id", label: "الصنف", type: "variant", required: true },
      { key: "qty", label: "الفرق (+ أو -)", type: "number", required: true },
      { key: "note", label: "السبب", type: "text" },
    ],
  },
  {
    id: "inventory.transfer", group: "inventory", title: "تحويل بين مستودعات",
    fields: [
      { key: "from_warehouse_id", label: "من", type: "warehouse", required: true },
      { key: "to_warehouse_id", label: "إلى", type: "warehouse", required: true },
      { key: "variant_id", label: "الصنف", type: "variant", required: true },
      { key: "qty", label: "الكمية", type: "number", required: true },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
  },
  {
    id: "inventory.count", group: "inventory", title: "جرد وتسوية الرصيد",
    fields: [
      { key: "warehouse_id", label: "المستودع", type: "warehouse", required: true },
      { key: "variant_id", label: "الصنف", type: "variant", required: true },
      { key: "counted_qty", label: "الكمية الفعلية", type: "number", required: true },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
  },
  {
    id: "accounting.voucher", group: "accounting", title: "سند قبض / دفع",
    fields: [
      { key: "type", label: "النوع", type: "select", options: ["receipt", "payment"], default: "receipt", required: true },
      { key: "account_id", label: "الحساب", type: "account", required: true },
      { key: "amount", label: "المبلغ", type: "number", required: true },
      { key: "voucher_date", label: "التاريخ", type: "date" },
      { key: "description", label: "البيان", type: "text" },
    ],
  },
  {
    id: "accounting.journal", group: "accounting", title: "قيد يومي بسيط",
    fields: [
      { key: "debit_account_id", label: "حساب مدين", type: "account", required: true },
      { key: "credit_account_id", label: "حساب دائن", type: "account", required: true },
      { key: "amount", label: "المبلغ", type: "number", required: true },
      { key: "entry_date", label: "التاريخ", type: "date" },
      { key: "description", label: "البيان", type: "text" },
    ],
  },
  {
    id: "accounting.journal.compound", group: "accounting", title: "قيد يومي مركّب (حتى 3 أزواج)",
    fields: [
      { key: "entry_date", label: "التاريخ", type: "date" },
      { key: "description", label: "البيان", type: "text" },
      { key: "debit_account_id_1", label: "مدين 1", type: "account", required: true },
      { key: "credit_account_id_1", label: "دائن 1", type: "account", required: true },
      { key: "amount_1", label: "المبلغ 1", type: "number", required: true },
      { key: "debit_account_id_2", label: "مدين 2 (اختياري)", type: "account" },
      { key: "credit_account_id_2", label: "دائن 2 (اختياري)", type: "account" },
      { key: "amount_2", label: "المبلغ 2 (اختياري)", type: "number", default: 0 },
      { key: "debit_account_id_3", label: "مدين 3 (اختياري)", type: "account" },
      { key: "credit_account_id_3", label: "دائن 3 (اختياري)", type: "account" },
      { key: "amount_3", label: "المبلغ 3 (اختياري)", type: "number", default: 0 },
    ],
  },
  {
    id: "accounting.close-period", group: "accounting", title: "إغلاق فترة وتحويل النتيجة للأرباح المحتجزة",
    fields: [
      { key: "period_id", label: "الفترة المالية (مغلقة)", type: "period", required: true },
      { key: "retained_earnings_account_id", label: "حساب الأرباح المحتجزة", type: "account", required: true },
    ],
  },
  {
    id: "purchases.payment", group: "purchases", title: "تسجيل سداد مورد",
    fields: [
      { key: "supplier_id", label: "المورد", type: "supplier", required: true },
      { key: "bill_id", label: "فاتورة محددة (اختياري — وإلا الأقدم استحقاقًا)", type: "bill" },
      { key: "amount", label: "المبلغ", type: "number", required: true },
      { key: "payment_date", label: "تاريخ السداد", type: "date" },
      { key: "method_name", label: "طريقة الدفع", type: "text", default: "cash" },
      { key: "notes", label: "ملاحظات", type: "text" },
    ],
  },
  {
    id: "hr.attendance.in", group: "hr", title: "تسجيل حضور",
    fields: [
      { key: "employee_id", label: "الموظف", type: "employee", required: true },
      { key: "method", label: "الطريقة", type: "select", options: ["manual", "qr", "biometric"], default: "manual" },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
  },
  {
    id: "hr.attendance.out", group: "hr", title: "تسجيل انصراف",
    fields: [
      { key: "employee_id", label: "الموظف", type: "employee", required: true },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
  },
  {
    id: "hr.payroll", group: "hr", title: "إضافة راتب",
    fields: [
      { key: "employee_id", label: "الموظف", type: "employee", required: true },
      { key: "period", label: "الفترة", type: "text", required: true },
      { key: "bonus", label: "مكافآت", type: "number", default: 0 },
      { key: "deduction", label: "استقطاعات", type: "number", default: 0 },
      { key: "voucher_account_id", label: "حساب صرف الراتب (اختياري)", type: "account" },
      { key: "note", label: "ملاحظة", type: "text" },
    ],
  },
  {
    id: "crm.quote.to-sale", group: "crm", title: "تحويل عرض سعر لفاتورة",
    fields: [
      { key: "quote_id", label: "عرض السعر", type: "text", required: true },
      { key: "variant_id", label: "الصنف", type: "variant", required: true },
      { key: "qty", label: "الكمية", type: "number", default: 1, required: true },
      { key: "unit_price", label: "سعر الوحدة", type: "number", default: 0 },
    ],
  },
];

// Explicit columns for ledger/document tables whose UI uses specialized actions.
const EXTRA_TABLE_COLS = {
  local_stock_movements: `warehouse_id text, variant_id text, movement_type text, qty numeric, qty_in_base numeric,
    unit_cost numeric, reference_type text, reference_id text, occurred_at text, note text`,
  local_stock_transfers: `from_warehouse_id text, to_warehouse_id text, variant_id text, qty numeric,
    status text, reference_no text, note text`,
  local_inventory_counts: `warehouse_id text, variant_id text, expected_qty numeric, counted_qty numeric,
    difference_qty numeric, status text, note text`,
  local_vouchers: `no text, type text, voucher_date text, account_id text, amount numeric, description text`,
  local_journal_entries: `no text, entry_date text, debit numeric, credit numeric, description text, status text`,
  local_hr_attendance_logs: `employee_id text, method text, clock_in_at text, clock_out_at text, note text`,
  local_hr_payroll_runs: `period text, employee_id text, base_salary numeric, bonus numeric, deduction numeric,
    net numeric, note text, status text`,
  local_notification_logs: `recipient text, channel text, status text, note text`,
};

// Additive local schema only; never alters existing POS/activation/auth tables.
export function ensureModuleSchema(db) {
  for (const sql of [
    "alter table local_variants add column product_name text",
    "alter table local_variants add column category_name text",
    "alter table local_variants add column unit_name text",
    "alter table local_variants add column cost numeric default 0",
    "alter table local_variants add column min_qty numeric default 0",
    "alter table local_variants add column max_qty numeric default 0",
    "alter table local_variants add column created_at text",
    "alter table local_variants add column local_dirty integer default 0",
    "alter table local_stock add column local_dirty integer default 0",
  ]) { try { db.exec(sql); } catch {} }

  for (const mod of MODULES) {
    if (!mod.table || mod.id === "catalog.products") continue;
    const cols = [(mod.fields || []).map(colDef).join(", "), EXTRA_TABLE_COLS[mod.table]].filter(Boolean).join(", ");
    db.exec(`create table if not exists ${mod.table}(${BASE_COLS}, ${cols})`);
    try { db.exec(`alter table ${mod.table} add column local_dirty integer default 0`); } catch {}
  }
  db.exec(`
    create index if not exists idx_stock_movements_at on local_stock_movements(occurred_at desc);
    create index if not exists idx_crm_contacts_name on local_crm_contacts(name);
    create index if not exists idx_hr_employees_name on local_hr_employees(full_name);
  `);
  // Runs after all module tables exist so additive columns are applied on fresh DBs too.
  ensureLinkSchema(db);
}

function tableOf(moduleId) {
  const mod = MODULE_MAP.get(moduleId);
  if (!mod?.table) throw new CloudError("وحدة غير معروفة", 404);
  return mod;
}

function normalizeValue(f, v) {
  const raw = (v === undefined || v === null || v === "") ? f.default : v;
  if (raw === undefined || raw === null) return null;
  if (f.type === "number") return num(raw);
  if (f.type === "bool") return raw === true || raw === 1 || raw === "1" || raw === "true" ? 1 : 0;
  return String(raw).trim();
}

export function listModuleRows(db, moduleId) {
  if (moduleId === "inventory.stock") return listStockRows(db);
  if (moduleId === "accounting.reports") return listAccountRows(db);
  const mod = tableOf(moduleId);
  return db.prepare(`select * from ${mod.table} order by coalesce(updated_at, created_at) desc limit 500`).all();
}

function nameMap(db, table, col = "name") {
  const out = new Map();
  try { for (const r of db.prepare(`select id, ${col} from ${table}`).all()) out.set(r.id, r[col]); } catch {}
  return out;
}

function listStockRows(db) {
  const wh = nameMap(db, "local_warehouses");
  const v = db.prepare("select * from local_variants").all();
  const byVariant = new Map(v.map((x) => [x.id, x]));
  const rows = db.prepare("select * from local_stock").all();
  const out = rows.map((r) => {
    const item = byVariant.get(r.variant_id) || {};
    return {
      id: `${r.tenant_id}:${r.warehouse_id}:${r.variant_id}`,
      warehouse: wh.get(r.warehouse_id) || r.warehouse_id,
      name: item.name || item.product_name || r.variant_id,
      sku: item.sku || "",
      on_hand_qty: Number(r.on_hand_qty || 0),
      min_qty: Number(item.min_qty || 0),
      avg_cost: item.cost ?? null,
      local_dirty: !!r.local_dirty,
      updated_at: r.updated_at,
    };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
  // Also show active catalog items with no stock row yet (zero balance).
  const defaultWh = db.prepare("select id, name from local_warehouses where is_default=1 or is_active=1 order by is_default desc limit 1").get();
  const have = new Set(rows.map((r) => r.variant_id));
  for (const item of v) {
    if (have.has(item.id) || !defaultWh) continue;
    out.push({
      id: `${item.tenant_id || ""}:${defaultWh.id}:${item.id}`,
      warehouse: defaultWh.name, name: item.name || item.product_name || item.id, sku: item.sku || "",
      on_hand_qty: 0, min_qty: Number(item.min_qty || 0), avg_cost: item.cost ?? null,
      local_dirty: false, updated_at: null,
    });
  }
  return out;
}

function listAccountRows(db) {
  return db.prepare("select * from local_accounts order by code").all();
}

// Enrich rows for display-friendly columns (id -> name).
export function enrichModuleRows(db, moduleId, rows) {
  const wh = nameMap(db, "local_warehouses");
  const variants = nameMap(db, "local_variants");
  const contacts = nameMap(db, "local_crm_contacts");
  const employees = nameMap(db, "local_hr_employees", "full_name");
  const accounts = nameMap(db, "local_accounts");
  const suppliers = nameMap(db, "local_suppliers");
  const bills = nameMap(db, "local_supplier_bills", "no");
  return rows.map((r) => ({
    ...r,
    warehouse: r.warehouse || wh.get(r.warehouse_id) || r.from_warehouse || r.to_warehouse || "-",
    from_warehouse: r.from_warehouse || wh.get(r.from_warehouse_id) || "-",
    to_warehouse: r.to_warehouse || wh.get(r.to_warehouse_id) || "-",
    variant: r.variant || variants.get(r.variant_id) || "-",
    name: r.name || variants.get(r.variant_id) || "-",
    contact: r.contact || contacts.get(r.contact_id) || "-",
    supplier: r.supplier || suppliers.get(r.supplier_id) || "-",
    bill: r.bill || bills.get(r.bill_id) || r.bill_id || "-",
    employee: r.employee || employees.get(r.employee_id) || "-",
    account: r.account || accounts.get(r.account_id) || "-",
    is_active: r.is_active === 0 || r.is_active === false ? false : r.is_active === 1 || r.is_active === true ? true : r.is_active,
    is_default: r.is_default === 1 || r.is_default === true,
  }));
}

function assertRowDateOpen(db, table, fields) {
  const dayField = table === "local_supplier_bills" ? "bill_date" : table === "local_supplier_payments" ? "payment_date" : null;
  if (!dayField || !fields[dayField]) return;
  const closed = closedAccountingPeriod(db, fields.tenant_id ?? null, fields[dayField]);
  if (closed) throw new CloudError(`الفترة المالية «${closed.name || closed.start_date}» مغلقة ولا تُقبل فواتير أو سدادات جديدة`, 409);
}

export function createModuleRow(db, moduleId, body, actor, tenantId) {
  const mod = tableOf(moduleId);
  if (!mod.editable) throw new CloudError("هذه الوحدة لا تدعم الإضافة المباشرة؛ استخدم الإجراءات المخصصة", 400);
  const fields = {};
  for (const f of mod.fields) {
    if (f.required && (body[f.key] === undefined || body[f.key] === "")) throw new CloudError(`حقل مطلوب: ${f.label}`, 400);
    fields[f.key] = normalizeValue(f, body[f.key]);
  }
  assertRowDateOpen(db, mod.table, { ...fields, tenant_id: tenantId });
  const keys = Object.keys(fields);
  const id = rid(mod.id.replace(/\W+/g, "_").slice(0, 24));
  const now = nowIso();
  return transaction(db, () => {
    db.prepare(`insert into ${mod.table}(id,tenant_id,created_at,updated_at,local_dirty,${keys.join(",")}) values(${Array(keys.length + 5).fill("?").join(",")})`)
      .run(id, tenantId, now, now, 1, ...keys.map((k) => fields[k]));
    const row = { id, tenant_id: tenantId, created_at: now, updated_at: now, local_dirty: 1, ...fields };
    logActivity(db, actor, `${mod.id}.created`, mod.table, id, { after: { id, ...fields } });
    enqueueModuleSyncEvent(db, { moduleId: mod.id, op: "upsert", row, tenantId });
    return row;
  });
}

export function updateModuleRow(db, moduleId, id, body, actor) {
  const mod = tableOf(moduleId);
  if (!mod.editable) throw new CloudError("هذه الوحدة لا تدعم التعديل المباشر", 400);
  const before = db.prepare(`select * from ${mod.table} where id=?`).get(id);
  if (!before) throw new CloudError("السجل غير موجود", 404);
  const fields = {};
  for (const f of mod.fields) {
    if (body[f.key] !== undefined) fields[f.key] = normalizeValue(f, body[f.key]);
  }
  const keys = Object.keys(fields);
  if (!keys.length) throw new CloudError("لا توجد حقول للتحديث", 400);
  assertRowDateOpen(db, mod.table, { ...before, ...fields });
  const updatedAt = nowIso();
  return transaction(db, () => {
    db.prepare(`update ${mod.table} set ${keys.map((k) => `${k}=?`).join(",")}, updated_at=?, local_dirty=1 where id=?`)
      .run(...keys.map((k) => fields[k]), updatedAt, id);
    const row = { ...before, ...fields, updated_at: updatedAt, local_dirty: 1 };
    logActivity(db, actor, `${mod.id}.updated`, mod.table, id, { before, after: { id, ...fields } });
    enqueueModuleSyncEvent(db, { moduleId: mod.id, op: "upsert", row });
    // CRM quote status change creates a linked activity once.
    if (mod.id === "crm.quotes" && ["sent", "accepted"].includes(fields.status) && fields.status !== before.status) {
      const key = `crm.activity:${mod.table}:${id}:${fields.status}`;
      try {
        const exists = db.prepare("select id from local_posted_events where event_key=?").get(key);
        if (!exists) {
          db.prepare(`insert into local_posted_events(id,event_key,event_type,source_type,source_id,created_at) values(?,?,?,?,?,?)`)
            .run(rid("posted"), key, "crm.quote.status", mod.table, id, nowIso());
          db.prepare(`insert into local_crm_activities
            (id,tenant_id,contact_id,kind,body,occurred_at,entity_type,entity_id,created_at,updated_at,local_dirty)
            values(?,?,?,'quote',?,?,?,?,?,?,1)`)
            .run(rid("act"), before.tenant_id, before.contact_id,
              `عرض سعر ${before.no || id.slice(0, 8)}: ${fields.status}`, nowIso().slice(0, 10),
              mod.table, id, nowIso(), nowIso());
          logActivity(db, actor, "crm.quote.activity.created", "local_crm_activities", id, { quote_id: id, status: fields.status });
        }
      } catch {}
    }
    return row;
  });
}

function stockRow(db, tenantId, warehouseId, variantId) {
  return db.prepare("select * from local_stock where tenant_id=? and warehouse_id=? and variant_id=?")
    .get(tenantId, warehouseId, variantId) || null;
}

function setLocalStock(db, tenantId, warehouseId, variantId, onHand, delta = null) {
  db.prepare(`insert into local_stock(tenant_id,warehouse_id,variant_id,on_hand_qty,local_dirty,updated_at)
    values(?,?,?,?,1,?) on conflict(tenant_id,warehouse_id,variant_id)
    do update set on_hand_qty=excluded.on_hand_qty, local_dirty=1, updated_at=excluded.updated_at`)
    .run(tenantId, warehouseId, variantId, Number(onHand), nowIso());
  if (delta !== null) {
    db.prepare(`insert into local_stock_movements
      (id,tenant_id,warehouse_id,variant_id,movement_type,qty,occurred_at,created_at)
      values(?,?,?,?,?,?,?,?)`)
      .run(rid("mov"), tenantId, warehouseId, variantId,
        delta > 0 ? "in" : "out", Math.abs(Number(delta)), nowIso(), nowIso());
    if (Number(delta) < 0) consumeStockBatches(db, { warehouseId, variantId, qty: Math.abs(Number(delta)) });
  }
}

function addMovement(db, actor, tenantId, { warehouseId, variantId, movementType, qty, unitCost = 0, referenceType = null, referenceId = null, note = null }) {
  const id = rid("mov");
  db.prepare(`insert into local_stock_movements
    (id,tenant_id,warehouse_id,variant_id,movement_type,qty,unit_cost,reference_type,reference_id,note,occurred_at,created_at)
    values(?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, tenantId, warehouseId, variantId, movementType, Number(qty), Number(unitCost || 0),
      referenceType, referenceId, note || null, nowIso(), nowIso());
  logActivity(db, actor, `inventory.movement.${movementType}`, "local_stock_movements", id,
    { warehouse_id: warehouseId, variant_id: variantId, qty: Number(qty), note: note || null });
  return id;
}

export function applyModuleAction(db, actionId, body, actor, tenantId) {
  const def = ACTIONS.find((a) => a.id === actionId);
  if (!def) throw new CloudError("إجراء غير معروف", 404);
  const b = {};
  for (const f of def.fields) b[f.key] = normalizeValue(f, body[f.key]);
  for (const f of def.fields) if (f.required && (b[f.key] === null || b[f.key] === "")) throw new CloudError(`حقل مطلوب: ${f.label}`, 400);

  return transaction(db, () => executeModuleAction(db, actionId, b, actor, tenantId));
}

function executeModuleAction(db, actionId, b, actor, tenantId) {
  const currentStock = (wh, v) => Number(stockRow(db, tenantId, wh, v)?.on_hand_qty || 0);
  const whName = (id) => nameMap(db, "local_warehouses").get(id) || id;
  const vName = (id) => nameMap(db, "local_variants").get(id) || id;
  const postInventoryCost = (movementId, delta) => {
    const item = db.prepare("select cost from local_variants where id=?").get(b.variant_id);
    if (!item || !Number(item.cost)) return;
    postAccountingForEvent(db, actor, tenantId, {
      triggerType: "inventory.adjustment", sourceType: "local_stock_movements", sourceId: movementId,
      amount: Math.abs(num(delta)) * num(item.cost), currencyCode: qMeta(db, "currency_code"),
      description: `تسوية مخزون: ${vName(b.variant_id)} (${whName(b.warehouse_id || b.from_warehouse_id)})`,
    });
  };
  const qMeta = (db, key) => { try { return db.prepare("select value from meta where key=?").get(key)?.value || null; } catch { return null; } };

  if (actionId === "inventory.opening") {
    const diff = num(b.qty) - currentStock(b.warehouse_id, b.variant_id);
    setLocalStock(db, tenantId, b.warehouse_id, b.variant_id, num(b.qty));
    const movId = addMovement(db, actor, tenantId, {
      warehouseId: b.warehouse_id, variantId: b.variant_id, movementType: "opening",
      qty: diff, unitCost: b.unit_cost, note: b.note,
    });
    return { ok: true, id: movId, on_hand_qty: num(b.qty) };
  }
  if (actionId === "inventory.adjust") {
    const delta = num(b.qty);
    if (!delta) throw new CloudError("الفرق يجب أن لا يكون صفرًا", 400);
    const next = currentStock(b.warehouse_id, b.variant_id) + delta;
    setLocalStock(db, tenantId, b.warehouse_id, b.variant_id, next, delta);
    const movId = addMovement(db, actor, tenantId, {
      warehouseId: b.warehouse_id, variantId: b.variant_id, movementType: "adjustment",
      qty: delta, note: b.note,
    });
    postInventoryCost(movId, delta);
    return { ok: true, id: movId, on_hand_qty: next };
  }
  if (actionId === "inventory.transfer") {
    if (b.from_warehouse_id === b.to_warehouse_id) throw new CloudError("المستودعان متطابقان", 400);
    const qty = num(b.qty);
    if (qty <= 0) throw new CloudError("الكمية يجب أن تكون أكبر من صفر", 400);
    const fromAvail = currentStock(b.from_warehouse_id, b.variant_id);
    if (fromAvail < qty) throw new CloudError(`الرصيد غير كافٍ في ${whName(b.from_warehouse_id)} (المتاح: ${fromAvail})`, 400);
    const id = rid("transfer");
    db.prepare(`insert into local_stock_transfers
      (id,tenant_id,from_warehouse_id,to_warehouse_id,variant_id,qty,status,note,created_at,updated_at)
      values(?,?,?,?,?,?,'completed',?,?,?)`)
      .run(id, tenantId, b.from_warehouse_id, b.to_warehouse_id, b.variant_id, qty, b.note, nowIso(), nowIso());
    setLocalStock(db, tenantId, b.from_warehouse_id, b.variant_id, fromAvail - qty, -qty);
    setLocalStock(db, tenantId, b.to_warehouse_id, b.variant_id, currentStock(b.to_warehouse_id, b.variant_id) + qty, qty);
    addMovement(db, actor, tenantId, { warehouseId: b.from_warehouse_id, variantId: b.variant_id, movementType: "transfer_out", qty, referenceType: "local_stock_transfers", referenceId: id, note: b.note });
    addMovement(db, actor, tenantId, { warehouseId: b.to_warehouse_id, variantId: b.variant_id, movementType: "transfer_in", qty, referenceType: "local_stock_transfers", referenceId: id, note: b.note });
    logActivity(db, actor, "inventory.transfer.completed", "local_stock_transfers", id, { qty, from_warehouse_id: b.from_warehouse_id, to_warehouse_id: b.to_warehouse_id });
    return { ok: true, id };
  }
  if (actionId === "inventory.count") {
    const expected = currentStock(b.warehouse_id, b.variant_id);
    const counted = num(b.counted_qty);
    const diff = counted - expected;
    const id = rid("count");
    db.prepare(`insert into local_inventory_counts
      (id,tenant_id,warehouse_id,variant_id,expected_qty,counted_qty,difference_qty,status,note,created_at,updated_at)
      values(?,?,?,?,?,?,?,'approved',?,?,?)`)
      .run(id, tenantId, b.warehouse_id, b.variant_id, expected, counted, diff, b.note, nowIso(), nowIso());
    if (diff !== 0) {
      setLocalStock(db, tenantId, b.warehouse_id, b.variant_id, counted, diff);
      const movId = addMovement(db, actor, tenantId, { warehouseId: b.warehouse_id, variantId: b.variant_id, movementType: "adjustment", qty: diff, referenceType: "local_inventory_counts", referenceId: id, note: b.note || "جرد" });
      postInventoryCost(movId, diff);
    }
    logActivity(db, actor, "inventory.count.approved", "local_inventory_counts", id, { expected, counted, diff });
    return { ok: true, id, expected, counted, diff };
  }

  const nextNo = (prefix) => `${prefix}-${Date.now().toString().slice(-8)}`;
  const assertAccountingPeriodOpen = (day) => {
    const closed = closedAccountingPeriod(db, tenantId, day);
    if (closed) throw new CloudError(`الفترة المالية «${closed.name || closed.start_date}» مغلقة ولا تُقبل قيود أو سندات جديدة`, 409);
  };

  if (actionId === "accounting.voucher") {
    assertAccountingPeriodOpen(b.voucher_date);
    const acc = db.prepare("select * from local_accounts where id=?").get(b.account_id);
    if (!acc) throw new CloudError("الحساب غير موجود", 400);
    const amount = num(b.amount);
    const sign = b.type === "receipt" ? 1 : -1;
    const id = rid("voucher");
    const no = nextNo(b.type === "receipt" ? "RCV" : "PAY");
    db.prepare(`insert into local_vouchers(id,tenant_id,no,type,voucher_date,account_id,amount,description,created_at,updated_at)
      values(?,?,?,?,?,?,?,?,?,?)`)
      .run(id, tenantId, no, b.type, b.voucher_date || nowIso().slice(0, 10), b.account_id, amount, b.description, nowIso(), nowIso());
    db.prepare("update local_accounts set balance=coalesce(balance,0)+?, updated_at=? where id=?")
      .run(sign * amount, nowIso(), b.account_id);
    logActivity(db, actor, `accounting.voucher.${b.type}`, "local_vouchers", id, { no, amount, account_id: b.account_id });
    return { ok: true, id, no };
  }
  if (actionId === "accounting.journal") {
    assertAccountingPeriodOpen(b.entry_date);
    if (b.debit_account_id === b.credit_account_id) throw new CloudError("الحسابان متطابقان", 400);
    const d = db.prepare("select 1 from local_accounts where id=?").get(b.debit_account_id);
    const c = db.prepare("select 1 from local_accounts where id=?").get(b.credit_account_id);
    if (!d || !c) throw new CloudError("أحد الحسابات غير موجود", 400);
    const amount = num(b.amount);
    const id = rid("journal");
    const no = nextNo("JE");
    db.prepare(`insert into local_journal_entries(id,tenant_id,no,entry_date,debit,credit,description,status,debit_account_id,credit_account_id,currency_code,auto_posted,created_at,updated_at)
      values(?,?,?,?,?,?,?,'posted',?,?,?,0,?,?)`)
      .run(id, tenantId, no, b.entry_date || nowIso().slice(0, 10), amount, amount, b.description, b.debit_account_id, b.credit_account_id, qMeta(db, "currency_code"), nowIso(), nowIso());
    db.prepare("update local_accounts set balance=coalesce(balance,0)+?, updated_at=? where id=?").run(amount, nowIso(), b.debit_account_id);
    db.prepare("update local_accounts set balance=coalesce(balance,0)-?, updated_at=? where id=?").run(amount, nowIso(), b.credit_account_id);
    logActivity(db, actor, "accounting.journal.posted", "local_journal_entries", id, { no, amount, debit_account_id: b.debit_account_id, credit_account_id: b.credit_account_id });
    return { ok: true, id, no };
  }
  if (actionId === "accounting.journal.compound") {
    assertAccountingPeriodOpen(b.entry_date);
    const lineSpecs = [1, 2, 3].map((i) => ({
      debit_account_id: b[`debit_account_id_${i}`],
      credit_account_id: b[`credit_account_id_${i}`],
      amount: num(b[`amount_${i}`]),
    }));
    const activeLines = lineSpecs.filter((l) => l.amount > 0 || l.debit_account_id || l.credit_account_id);
    if (!activeLines.length) throw new CloudError("أضف سطرًا واحدًا على الأقل بمبلغ أكبر من صفر", 400);
    const no = nextNo("JE");
    const entryDate = b.entry_date || nowIso().slice(0, 10);
    const ids = [];
    let totalDebit = 0;
    for (const l of activeLines) {
      if (!(l.amount > 0)) throw new CloudError("كل سطر مفعّل يحتاج مبلغًا أكبر من صفر", 400);
      if (!l.debit_account_id || !l.credit_account_id) throw new CloudError("لكل سطر حساب مدين وحساب دائن", 400);
      if (l.debit_account_id === l.credit_account_id) throw new CloudError("الحسابان متطابقان في أحد الأسطر", 400);
      const d = db.prepare("select 1 from local_accounts where id=? and is_active=1").get(l.debit_account_id);
      const c = db.prepare("select 1 from local_accounts where id=? and is_active=1").get(l.credit_account_id);
      if (!d || !c) throw new CloudError("أحد الحسابات غير موجود أو غير نشط", 400);
      const id = rid("journal");
      db.prepare(`insert into local_journal_entries(id,tenant_id,no,entry_date,debit,credit,description,status,debit_account_id,credit_account_id,currency_code,auto_posted,created_at,updated_at)
        values(?,?,?,?,?,?,?,'posted',?,?,?,0,?,?)`)
        .run(id, tenantId, no, entryDate, l.amount, l.amount, b.description || null, l.debit_account_id, l.credit_account_id, qMeta(db, "currency_code"), nowIso(), nowIso());
      ids.push(id);
      totalDebit += l.amount;
    }
    for (const l of activeLines) {
      db.prepare("update local_accounts set balance=coalesce(balance,0)+?, updated_at=? where id=?").run(l.amount, nowIso(), l.debit_account_id);
      db.prepare("update local_accounts set balance=coalesce(balance,0)-?, updated_at=? where id=?").run(l.amount, nowIso(), l.credit_account_id);
    }
    logActivity(db, actor, "accounting.journal.compound.posted", "local_journal_entries", ids[0],
      { no, line_count: activeLines.length, total_debit: totalDebit, total_credit: totalDebit, entry_date: entryDate });
    return { ok: true, id: ids[0], no, line_count: activeLines.length, total_debit: totalDebit, total_credit: totalDebit };
  }
  if (actionId === "accounting.close-period") {
    const period = db.prepare("select * from local_accounting_periods where id=?").get(b.period_id);
    if (!period) throw new CloudError("الفترة المالية غير موجودة", 400);
    if (period.status !== "closed") throw new CloudError("يجب إغلاق الفترة أولًا من «الفترات المالية»", 409);
    const retained = db.prepare("select * from local_accounts where id=? and is_active=1").get(b.retained_earnings_account_id);
    if (!retained) throw new CloudError("حساب الأرباح المحتجزة غير موجود أو غير نشط", 400);
    if (!["equity", "liability"].includes(retained.type)) throw new CloudError("حساب الأرباح المحتجزة يجب أن يكون من نوع حقوق ملكية أو خصوم", 400);
    const prefix = `${period.id}:`;
    const done = db.prepare("select no from local_journal_entries where source_type='period_close' and substr(coalesce(source_id,''),1,?)=? limit 1")
      .get(prefix.length, prefix);
    if (done) return { ok: true, duplicate: true, no: done.no, line_count: 0, total_debit: 0, total_credit: 0 };
    const pnlAccounts = db.prepare("select * from local_accounts where type in ('revenue','expense') and is_active=1 and abs(coalesce(balance,0)) > 0.0001").all();
    if (!pnlAccounts.length) return { ok: true, no: null, line_count: 0, total_debit: 0, total_credit: 0, net_income: 0 };
    const no = nextNo("CLS");
    const entryDate = period.end_date || nowIso().slice(0, 10);
    const ids = [];
    let totalDebit = 0, totalCredit = 0, creditToRetained = 0;
    for (const acc of pnlAccounts) {
      const bal = num(acc.balance);
      const isCreditBalance = bal < 0;
      const amount = Math.abs(bal);
      const debitAcc = isCreditBalance ? acc.id : retained.id;
      const creditAcc = isCreditBalance ? retained.id : acc.id;
      const id = rid("journal");
      db.prepare(`insert into local_journal_entries
        (id,tenant_id,no,entry_date,debit,credit,description,status,source_type,source_id,debit_account_id,credit_account_id,currency_code,auto_posted,created_at,updated_at)
        values(?,?,?,?,?,?,?,'posted','period_close',?,?,?,?,0,?,?)`)
        .run(id, tenantId, no, entryDate, amount, amount,
          `إغلاق الفترة «${period.name || period.start_date}» — ${acc.name || acc.code}`,
          `${period.id}:${acc.id}`, debitAcc, creditAcc, qMeta(db, "currency_code"), nowIso(), nowIso());
      db.prepare("update local_accounts set balance=coalesce(balance,0)+?, updated_at=? where id=?").run(amount, nowIso(), debitAcc);
      db.prepare("update local_accounts set balance=coalesce(balance,0)-?, updated_at=? where id=?").run(amount, nowIso(), creditAcc);
      ids.push(id);
      totalDebit += amount;
      totalCredit += amount;
      creditToRetained += isCreditBalance ? amount : -amount;
    }
    logActivity(db, actor, "accounting.period_closed", "local_accounting_periods", period.id,
      { no, line_count: ids.length, total_debit: totalDebit, total_credit: totalCredit,
        net_income: creditToRetained, retained_earnings_account_id: retained.id, entry_date: entryDate });
    return { ok: true, id: ids[0], no, line_count: ids.length, total_debit: totalDebit, total_credit: totalCredit, net_income: creditToRetained };
  }
  if (actionId === "purchases.payment") {
    const day = b.payment_date || nowIso().slice(0, 10);
    assertAccountingPeriodOpen(day);
    const supplier = db.prepare("select * from local_suppliers where id=?").get(b.supplier_id);
    if (!supplier) throw new CloudError("المورد غير موجود", 400);
    const amount = num(b.amount);
    if (!(amount > 0)) throw new CloudError("المبلغ يجب أن يكون أكبر من صفر", 400);
    if (b.bill_id) {
      const bill = db.prepare("select * from local_supplier_bills where id=?").get(b.bill_id);
      if (!bill || bill.supplier_id !== b.supplier_id) throw new CloudError("الفاتورة المحددة لا تخص هذا المورد", 400);
    }
    const id = rid("suppay");
    const no = nextNo("SPAY");
    db.prepare(`insert into local_supplier_payments
      (id,tenant_id,no,supplier_id,bill_id,payment_date,amount,method_name,notes,created_at,updated_at)
      values(?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, tenantId, no, b.supplier_id, b.bill_id || null, day, amount, b.method_name || "cash", b.notes, nowIso(), nowIso());
    logActivity(db, actor, "purchases.payment.recorded", "local_supplier_payments", id,
      { no, supplier_id: b.supplier_id, bill_id: b.bill_id || null, amount, payment_date: day });
    return { ok: true, id, no, amount };
  }

  if (actionId === "hr.attendance.in" || actionId === "hr.attendance.out") {
    const emp = db.prepare("select * from local_hr_employees where id=?").get(b.employee_id);
    if (!emp) throw new CloudError("الموظف غير موجود", 400);
    const isIn = actionId.endsWith(".in");
    if (isIn) {
      const open = db.prepare("select id from local_hr_attendance_logs where employee_id=? and clock_out_at is null limit 1").get(b.employee_id);
      if (open) throw new CloudError("الموظف مسجّل حضور بالفعل ولم يسجّل انصرافًا", 409);
      const id = rid("att");
      db.prepare(`insert into local_hr_attendance_logs(id,tenant_id,employee_id,method,clock_in_at,note,created_at,updated_at)
        values(?,?,?,?,?,?,?,?)`)
        .run(id, tenantId, b.employee_id, b.method || "manual", nowIso(), b.note, nowIso(), nowIso());
      logActivity(db, actor, "hr.attendance.clock_in", "local_hr_attendance_logs", id, { employee_id: b.employee_id, method: b.method || "manual" });
      return { ok: true, id };
    }
    const open = db.prepare("select id from local_hr_attendance_logs where employee_id=? and clock_out_at is null order by clock_in_at desc limit 1").get(b.employee_id);
    if (!open) throw new CloudError("لا يوجد حضور مفتوح لهذا الموظف", 400);
    db.prepare("update local_hr_attendance_logs set clock_out_at=?, note=coalesce(?,note), updated_at=? where id=?")
      .run(nowIso(), b.note, nowIso(), open.id);
    logActivity(db, actor, "hr.attendance.clock_out", "local_hr_attendance_logs", open.id, { employee_id: b.employee_id });
    return { ok: true, id: open.id };
  }
  if (actionId === "hr.payroll") {
    const emp = db.prepare("select * from local_hr_employees where id=?").get(b.employee_id);
    if (!emp) throw new CloudError("الموظف غير موجود", 400);
    const dup = db.prepare("select * from local_hr_payroll_runs where employee_id=? and period=? limit 1")
      .get(b.employee_id, b.period);
    if (dup) return { ok: true, id: dup.id, net: num(dup.net), duplicate: true };
    const base = num(emp.base_salary);
    const bonus = num(b.bonus);
    const deduction = num(b.deduction);
    const currency = emp.currency_code || qMeta(db, "currency_code") || null;
    const id = rid("pay");
    const beforeNet = base + bonus - deduction;
    let remaining = Math.max(0, beforeNet);
    let advancesTotal = 0;
    const advanceDeductions = [];
    const advances = db.prepare("select * from local_hr_advances where employee_id=? and status in ('pending','approved') order by created_at")
      .all(b.employee_id);
    for (const a of advances) {
      if (remaining <= 0) break;
      if (a.currency_code && currency && String(a.currency_code).toUpperCase() !== String(currency).toUpperCase()) continue;
      const available = num(a.amount) - num(a.deducted_amount);
      if (available <= 0) continue;
      const take = Math.min(available, remaining);
      const paid = num(a.deducted_amount) + take;
      db.prepare("update local_hr_advances set deducted_amount=?, payroll_run_id=?, status=?, updated_at=? where id=?")
        .run(paid, id, paid >= num(a.amount) ? "repaid" : a.status, nowIso(), a.id);
      advancesTotal += take;
      remaining -= take;
      advanceDeductions.push({ advance_id: a.id, amount: take });
    }
    const net = Math.round((beforeNet - advancesTotal) * 100) / 100;
    db.prepare(`insert into local_hr_payroll_runs
      (id,tenant_id,period,employee_id,base_salary,bonus,deduction,net,note,status,currency_code,advances_total,created_at,updated_at)
      values(?,?,?,?,?,?,?,?,?,'posted',?,?,?,?)`)
      .run(id, tenantId, b.period, b.employee_id, base, bonus, deduction + advancesTotal, net,
        b.note, currency, advancesTotal, nowIso(), nowIso());
    const entries = postAccountingForEvent(db, actor, tenantId, {
      triggerType: "hr.payroll", sourceType: "local_hr_payroll_runs", sourceId: id,
      amount: net, currencyCode: currency,
      description: `راتب ${emp.full_name} — ${b.period}`,
    });
    const journalEntryId = entries[0]?.id || null;
    let voucherId = null;
    if (b.voucher_account_id && net > 0) {
      const acc = db.prepare("select id from local_accounts where id=? and is_active=1").get(b.voucher_account_id);
      if (acc) {
        voucherId = rid("voucher");
        db.prepare(`insert into local_vouchers
          (id,tenant_id,no,type,voucher_date,account_id,amount,description,currency_code,source_type,source_id,created_at,updated_at)
          values(?,?,?,'payment',?,?,?,?,?,'local_hr_payroll_runs',?,?,?)`)
          .run(voucherId, tenantId, nextNo("PAY"), nowIso().slice(0, 10), acc.id, net,
            `صرف راتب ${emp.full_name} — ${b.period}`, currency, id, nowIso(), nowIso());
        db.prepare("update local_accounts set balance=coalesce(balance,0)-?, updated_at=? where id=?").run(net, nowIso(), acc.id);
      }
    }
    if (journalEntryId || voucherId) {
      db.prepare("update local_hr_payroll_runs set journal_entry_id=?, voucher_id=?, updated_at=? where id=?")
        .run(journalEntryId, voucherId, nowIso(), id);
    }
    enqueueOutboxEvent(db, {
      id: `hr_payroll:${id}`, eventType: "hr.payroll.posted", entityId: id,
      payload: { id, tenant_id: tenantId, employee_id: b.employee_id, period: b.period, net, advances_total: advancesTotal,
        currency_code: currency, journal_entry_id: journalEntryId, voucher_id: voucherId, idempotency_key: id },
    });
    enqueueNotificationForEvent(db, {
      eventType: "hr.payroll.posted", sourceType: "local_hr_payroll_runs", sourceId: id,
      note: `تم إصدار راتب ${emp.full_name} عن ${b.period} بصافي ${net}`,
    });
    logActivity(db, actor, "hr.payroll.recorded", "local_hr_payroll_runs", id,
      { employee_id: b.employee_id, period: b.period, net, advances_total: advancesTotal,
        advance_deductions: advanceDeductions, journal_entry_id: journalEntryId, voucher_id: voucherId });
    return { ok: true, id, net, advances_total: advancesTotal, journal_entry_id: journalEntryId, voucher_id: voucherId };
  }
  if (actionId === "crm.quote.to-sale") {
    const quote = db.prepare("select * from local_crm_quotes where id=? or no=? limit 1").get(b.quote_id, b.quote_id);
    if (!quote) throw new CloudError("عرض السعر غير موجود", 404);
    if (quote.converted_sale_id) return { ok: true, sale_id: quote.converted_sale_id, duplicate: true };
    if (quote.status !== "accepted") throw new CloudError("يجب قبول عرض السعر أولًا قبل تحويله لفاتورة", 400);
    const variant = db.prepare("select * from local_variants where id=?").get(b.variant_id);
    if (!variant) throw new CloudError("الصنف غير موجود", 400);
    const currency = quote.currency_code || qMeta(db, "currency_code") || "SYP";
    const price = num(b.unit_price) || num(quote.amount);
    const sale = recordLocalSale(db, {
      idempotency_key: `quote:${quote.id}`,
      branch_id: qMeta(db, "branch_id"), warehouse_id: qMeta(db, "warehouse_id"),
      currency_code: currency, exchange_rate: 1,
      local_invoice_no: `Q-${quote.no || quote.id.slice(0, 8)}`,
      note: `تحويل عرض سعر ${quote.no || quote.id.slice(0, 8)}`,
      lines: [{ variant_id: variant.id, qty: num(b.qty) || 1, unit_price: price, discount_amount: 0, tax_amount: 0 }],
      payments: [{ method_name: "cash", amount: (num(b.qty) || 1) * price, currency_code: currency }],
    }, actor, tenantId);
    db.prepare("update local_crm_quotes set converted_sale_id=?, converted_at=?, status='accepted', updated_at=?, local_dirty=1 where id=?")
      .run(sale.id, nowIso(), nowIso(), quote.id);
    db.prepare(`insert into local_crm_activities
      (id,tenant_id,contact_id,kind,body,occurred_at,entity_type,entity_id,created_at,updated_at,local_dirty)
      values(?,?,?,'quote',?,?,?,?,?,?,1)`)
      .run(rid("act"), tenantId, quote.contact_id, `تحويل عرض السعر ${quote.no || quote.id.slice(0, 8)} إلى فاتورة ${sale.id.slice(0, 8)}`,
        nowIso().slice(0, 10), "local_crm_quotes", quote.id, nowIso(), nowIso());
    logActivity(db, actor, "crm.quote.converted", "local_crm_quotes", quote.id, { quote_id: quote.id, sale_id: sale.id, total: sale.total });
    return { ok: true, sale_id: sale.id, total: sale.total, links: sale.links };
  }
  throw new CloudError("إجراء غير منفّذ", 501);
}

export function moduleOptions(db) {
  const opts = {};
  for (const [key, table, col] of [
    ["warehouse", "local_warehouses", "name"],
    ["variant", "local_variants", "name"],
    ["account", "local_accounts", "name"],
    ["employee", "local_hr_employees", "full_name"],
    ["contact", "local_crm_contacts", "name"],
    ["supplier", "local_suppliers", "name"],
  ]) {
    try { opts[key] = db.prepare(`select id, ${col} as label from ${table} where is_active is null or is_active=1 order by ${col} limit 500`).all(); }
    catch { opts[key] = []; }
  }
  try { opts.bill = db.prepare("select id, coalesce(no, substr(id,1,8)) as label from local_supplier_bills order by coalesce(due_date, bill_date, created_at) desc limit 500").all(); }
  catch { opts.bill = []; }
  try { opts.period = db.prepare("select id, name as label from local_accounting_periods order by start_date desc limit 200").all(); }
  catch { opts.period = []; }
  return opts;
}

export function dashboardSummary(db) {
  const count = (t, where = "") => { try { return db.prepare(`select count(*) c from ${t} ${where}`).get().c; } catch { return 0; } };
  const today = new Date().toISOString().slice(0, 10);
  let salesToday = 0;
  try { salesToday = db.prepare("select count(*) c from local_sales where created_at >= ?").get(today + "T00:00:00").c; } catch {}
  let outboxPending = 0;
  try { outboxPending = db.prepare("select count(*) c from sync_outbox where status in ('pending','error')").get().c; } catch {}
  let lowStock = [];
  try {
    lowStock = db.prepare(`select s.warehouse_id, s.variant_id, s.on_hand_qty, v.name, v.min_qty
      from local_stock s left join local_variants v on v.id=s.variant_id
      where coalesce(v.min_qty,0) > 0 and s.on_hand_qty < v.min_qty limit 10`).all();
  } catch {}
  return {
    salesToday,
    catalogItems: count("local_variants", "where is_active=1"),
    warehouses: count("local_warehouses", "where is_active=1"),
    stockRows: count("local_stock"),
    accounts: count("local_accounts", "where is_active=1"),
    contacts: count("local_crm_contacts"),
    employees: count("local_hr_employees", "where status='active'"),
    outboxPending,
    lowStock,
  };
}
