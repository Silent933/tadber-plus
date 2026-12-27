import crypto from "node:crypto";
import { authedFetch, CloudError } from "./cloud.js";
import { q } from "./db.js";

const CAPS_TTL_MS = 10 * 60 * 1000;

// Read-only probes: exact minimum columns needed for a safe pull/push.
const PROBES = [
  { group: "catalog", label: "الكتالوج", tables: ["product_variants?select=id,tenant_id,sku&limit=1"] },
  { group: "inventory", label: "المخزون", tables: ["stock_items?select=tenant_id,warehouse_id,variant_id,on_hand_qty&limit=1"] },
  { group: "accounting", label: "المحاسبة", tables: ["accounts?select=id,tenant_id,code,name_ar,type,normal_balance&limit=1"] },
  { group: "crm", label: "CRM", tables: ["crm_contacts?select=id,tenant_id,name&limit=1"] },
  { group: "hr", label: "الموارد البشرية", tables: ["hr_employees?select=id,tenant_id,employee_code,full_name&limit=1"] },
  { group: "notifications", label: "الإشعارات", tables: ["notifications_templates?select=id,tenant_id,name,channel,body&limit=1"] },
];

// Only modules whose local fields satisfy cloud NOT NULL / CHECK / FK constraints.
const MODULE_MAP = {
  "accounting.accounts": {
    table: "accounts", localTable: "local_accounts", onConflict: "id",
    map: (r, tid) => ({
      id: deterministicUuid(tid, "accounting.accounts", r.id),
      tenant_id: tid, code: r.code, name_ar: r.name,
      type: ["asset", "liability", "equity", "revenue", "expense"].includes(r.type) ? r.type : "asset",
      normal_balance: ["debit", "credit"].includes(r.normal_balance) ? r.normal_balance : "debit",
      is_active: r.is_active === 0 || r.is_active === false ? false : true,
    }),
  },
  "crm.contacts": {
    table: "crm_contacts", localTable: "local_crm_contacts", onConflict: "id",
    map: (r, tid) => ({
      id: deterministicUuid(tid, "crm.contacts", r.id),
      tenant_id: tid, name: r.name, phone: r.phone || null, email: r.email || null,
      company_name: r.company || null,
      type: ["lead", "customer"].includes(r.type) ? r.type : "lead",
      status: ["new", "contacted", "qualified", "customer", "lost"].includes(r.status) ? r.status : "new",
      notes: r.notes || null,
    }),
  },
  "hr.employees": {
    table: "hr_employees", localTable: "local_hr_employees", onConflict: "id",
    map: (r, tid) => ({
      id: deterministicUuid(tid, "hr.employees", r.id),
      tenant_id: tid, employee_code: r.employee_code || String(r.id).slice(0, 24),
      full_name: r.full_name, phone: r.phone || null, job_title: r.job_title || null,
      hire_date: r.hire_date || null, base_salary: Number(r.base_salary || 0),
      currency_code: r.currency_code || null,
      status: ["active", "inactive", "terminated"].includes(r.status) ? r.status : "active",
    }),
  },
  "notifications.templates": {
    table: "notifications_templates", localTable: "local_notification_templates", onConflict: "id",
    map: (r, tid) => ({
      id: deterministicUuid(tid, "notifications.templates", r.id),
      tenant_id: tid, name: r.code, channel: ["whatsapp", "email", "sms", "in_app"].includes(r.channel) ? r.channel : "whatsapp",
      body: r.body, is_active: r.is_active === 0 || r.is_active === false ? false : true,
    }),
  },
};

export function deterministicUuid(tenantId, scope, localId) {
  const digest = crypto.createHash("sha256").update(`${tenantId || "local"}:${scope}:${localId}`).digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const h = digest.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function sessionStore(db) {
  return {
    get: () => db.prepare("select * from session where id=1").get(),
    save: (s) => {
      if (!s) return;
      db.prepare("update session set access_token=?,refresh_token=?,expires_at=? where id=1")
        .run(s.access_token ?? null, s.refresh_token ?? null, s.expires_at ?? null);
    },
  };
}

function classifyCloudError(e) {
  const status = e?.status || 0;
  const msg = e instanceof Error ? e.message : String(e);
  if (status === 401 || status === 403) return { state: "unauthorized", reason: "لا تملك صلاحية السحابة لهذا القسم (تحقق من دور المدير في Supabase)" };
  if (/PGRST205|could not find the table|schema cache|42703|PGRST204|column .* does not exist/i.test(msg)) {
    return { state: "local_only", reason: "الجدول السحابي أو أعمدته غير مطبّقة بعد — يبقى القسم محليًا بالكامل" };
  }
  return { state: "offline", reason: msg.slice(0, 180) };
}

/** Read-only capability check using the manager's JWT; never returns URLs, keys or tokens. */
export async function detectCapabilities(cfg, db, { force = false } = {}) {
  const tid = db.prepare("select tenant_id from activation where id=1").get()?.tenant_id || "";
  const cacheKey = `cloud_caps:v1:${tid}`;
  if (!force) {
    try {
      const cached = JSON.parse(q.getMeta(db, cacheKey) || "null");
      if (cached && Date.now() - cached.at < CAPS_TTL_MS) return cached.items;
    } catch {}
  }
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    return PROBES.map((p) => ({ group: p.group, label: p.label, state: "not_configured", reason: "لم تُضبط بيانات السحابة محليًا" }));
  }
  const store = sessionStore(db);
  if (!store.get()?.access_token) {
    return PROBES.map((p) => ({ group: p.group, label: p.label, state: "not_signed_in", reason: "سجّل الدخول بحساب مدير سحابي لفحص التوفر" }));
  }
  const items = [];
  for (const p of PROBES) {
    let state = "available", reason = "متاح للمزامنة";
    try {
      await authedFetch(cfg, store.get, store.save, `/rest/v1/${p.tables[0]}`);
    } catch (e) {
      ({ state, reason } = classifyCloudError(e));
    }
    items.push({ group: p.group, label: p.label, state, reason });
  }
  if (items.some((x) => x.state !== "offline")) {
    try { q.setMeta(db, cacheKey, JSON.stringify({ at: Date.now(), items })); } catch {}
  }
  return items;
}

export function moduleMapping(moduleId) {
  return MODULE_MAP[moduleId] || null;
}

/** Capability-aware check: refuses to push a module whose group is not available. */
export function canPushModule(moduleId, capabilities) {
  const map = MODULE_MAP[moduleId];
  if (!map) return false;
  const group = groupForModule(moduleId);
  const cap = (capabilities || []).find((c) => c.group === group);
  return cap?.state === "available";
}

function groupForModule(moduleId) {
  if (moduleId.startsWith("accounting.")) return "accounting";
  if (moduleId.startsWith("crm.")) return "crm";
  if (moduleId.startsWith("hr.")) return "hr";
  if (moduleId.startsWith("notifications.")) return "notifications";
  if (moduleId.startsWith("catalog.")) return "catalog";
  if (moduleId.startsWith("inventory.")) return "inventory";
  return null;
}

/** Upserts one local module row into its compatible cloud table, using a deterministic UUID. */
export async function pushModuleRow(cfg, db, { moduleId, row, tenantId }) {
  const mapping = MODULE_MAP[moduleId];
  if (!mapping) throw new CloudError(`لا يوجد ربط سحابي آمن لوحدة ${moduleId}`, 400);
  if (!tenantId) throw new CloudError("يلزم تنشيط المستأجر قبل المزامنة السحابية", 400);
  const body = mapping.map(row, tenantId);
  const store = sessionStore(db);
  return authedFetch(cfg, store.get, store.save,
    `/rest/v1/${mapping.table}?on_conflict=${mapping.onConflict}`,
    { method: "POST", body, prefer: "resolution=merge-duplicates,return=representation" });
}
