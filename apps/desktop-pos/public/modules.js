// Dynamic local-first business modules and desktop sidebar (mirrors web-admin sections).
// All reads/writes go to the local Node/SQLite server; no Supabase/Vercel calls.
const GROUP_TITLES = {
  catalog: "الكتالوج",
  inventory: "المخزون",
  accounting: "المحاسبة",
  crm: "إدارة العلاقات والمشاريع (CRM)",
  hr: "الموارد البشرية (HR)",
  notifications: "الإشعارات",
};
const CORE_NAV = [
  { id: "dashboard", label: "لوحة التحكم" },
  { id: "pos", label: "نقطة البيع (POS)" },
];
const MANAGER_NAV = [
  { id: "settings", label: "الإعدادات والترخيص" },
  { id: "sync", label: "المزامنة والسحابة" },
  { id: "users", label: "الحسابات المحلية" },
  { id: "audit", label: "سجل العمليات (LOG)" },
];
const COL_LABELS = {
  id: "المعرّف", name: "الاسم", sku: "SKU", barcode: "الباركود", price: "السعر", cost: "التكلفة",
  min_qty: "الحد الأدنى", max_qty: "الحد الأقصى", is_active: "نشط", product_name: "المنتج",
  category_name: "التصنيف", unit_name: "الوحدة", currency_code: "العملة", code: "الرمز",
  symbol: "الرمز", discount_percent: "خصم %", prefix: "البادئة", weight_digits: "خانات الوزن",
  price_digits: "خانات السعر", parent_name: "التصنيف الأب", is_default: "افتراضي",
  allow_negative_stock: "رصيد سالب", warehouse: "المستودع", warehouse_id: "المستودع",
  from_warehouse: "من", to_warehouse: "إلى", on_hand_qty: "الرصيد", avg_cost: "متوسط التكلفة",
  updated_at: "آخر تحديث", created_at: "تاريخ الإنشاء", occurred_at: "التوقيت",
  movement_type: "الحركة", qty: "الكمية", unit_cost: "التكلفة", reference_type: "المرجع",
  reference_no: "الرقم", note: "ملاحظة", expected_qty: "المتوقع", counted_qty: "الفعلي",
  difference_qty: "الفرق", status: "الحالة", batch_no: "الدفعة", expiry_date: "الانتهاء",
  variant: "الصنف", type: "النوع", normal_balance: "الرصيد الطبيعي", balance: "الرصيد",
  start_date: "من", end_date: "إلى", no: "الرقم", voucher_date: "التاريخ", amount: "المبلغ",
  account: "الحساب", description: "البيان", entry_date: "التاريخ", debit: "مدين", credit: "دائن",
  phone: "الهاتف", email: "البريد", company: "الشركة", contact: "الجهة",
  title: "العنوان", stage: "المرحلة", expected_value: "القيمة المتوقعة",
  next_follow_up_at: "المتابعة", due_at: "التاريخ", priority: "الأولوية",
  body: "التفاصيل", starts_at: "التاريخ/الوقت", entity_type: "الكيان", entity_id: "معرّف الكيان",
  budget: "الميزانية", employee: "الموظف", employee_code: "الرقم الوظيفي",
  full_name: "الاسم الكامل", job_title: "المسمى الوظيفي", hire_date: "التوظيف",
  base_salary: "الراتب الأساسي", start_time: "البداية", end_time: "النهاية",
  method: "الطريقة", clock_in_at: "الحضور", clock_out_at: "الانصراف",
  leave_type: "نوع الإجازة", period: "الفترة", bonus: "مكافآت", deduction: "استقطاعات", net: "الصافي",
  channel: "القناة", template_code: "القالب", recipient: "المستلم", event_type: "الحدث",
};

let moduleMeta = null;
let activeView = "dashboard";
let activeModuleId = null;
let moduleRows = [];
let moduleOptions = {};
let moduleFormState = null;

function colLabel(k) { return COL_LABELS[k] || k; }
const BOOL_COLS = new Set(["is_active", "is_default", "allow_negative_stock"]);
function fmtVal(v, key) {
  if (v === null || v === undefined || v === "") return "—";
  if (BOOL_COLS.has(key)) return v === true || v === 1 || v === "1" ? "نعم" : "لا";
  return String(v);
}
function moduleById(id) { return (moduleMeta?.modules || []).find((m) => m.id === id); }

async function loadModuleMeta() {
  moduleMeta = await api("/api/modules/meta");
  renderSidebar();
  renderDashboard();
}

function navLink(id, label, kind = "view") {
  const href = kind === "module" ? `#module/${id}` : `#${id}`;
  return `<button type="button" class="side-link" data-nav="${esc(href.slice(1))}">${esc(label)}</button>`;
}

function renderSidebar() {
  const groups = [{ title: "الرئيسية", items: CORE_NAV.map((x) => navLink(x.id, x.label)) }];
  const byGroup = new Map();
  for (const mod of moduleMeta.modules || []) {
    if (!byGroup.has(mod.group)) byGroup.set(mod.group, []);
    byGroup.get(mod.group).push(navLink(mod.id, mod.title, "module"));
  }
  for (const [g, items] of byGroup) groups.push({ title: GROUP_TITLES[g] || g, items });
  if (currentUser?.role === "manager") {
    groups.push({ title: "الإدارة والتدقيق", items: MANAGER_NAV.map((x) => navLink(x.id, x.label)) });
  }
  $("sideNav").innerHTML = groups.map((g) => `<div class="side-group-wrap">
    <p class="side-group-title">${esc(g.title)}</p>
    <div class="side-group">${g.items.join("")}</div>
  </div>`).join("");
  $("sideNav").querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      location.hash = "#" + btn.getAttribute("data-nav");
      $("sidebar").classList.remove("open");
    });
  });
  $("sideTenant").textContent = (config.currency_code ? `العملة: ${config.currency_code} • ` : "") + "تشغيل محلي (Offline-first)";
}

function allViews() {
  return [...document.querySelectorAll("#mainContent .view")];
}

function setActiveNav(key) {
  $("sideNav").querySelectorAll(".side-link").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-nav") === key);
  });
}

async function navigateFromHash() {
  const raw = (location.hash || "").replace(/^#/, "");
  if (raw.startsWith("module/")) {
    const id = decodeURIComponent(raw.slice("module/".length));
    if (moduleById(id)) { await showModuleView(id); return; }
  }
  if (["dashboard", "pos", "settings", "sync", "users", "audit"].includes(raw)) {
    await showView(raw); return;
  }
  await showView("dashboard");
}

async function showView(id) {
  if (MANAGER_NAV.some((x) => x.id === id) && currentUser?.role !== "manager") id = "dashboard";
  activeView = id;
  activeModuleId = null;
  allViews().forEach((v) => { v.hidden = v.id !== "view-" + id; });
  setActiveNav(id);
  const names = { dashboard: "لوحة التحكم", pos: "نقطة البيع (POS)", settings: "الإعدادات والترخيص", sync: "المزامنة والسحابة", users: "الحسابات المحلية", audit: "سجل العمليات (LOG)" };
  $("breadcrumb").textContent = names[id] || "تَدبير";
  $("sidebar").classList.remove("open");
  if (id === "dashboard") { await loadModuleMeta(); renderDashboard(); }
  if (id === "pos") await doSearch();
  if (id === "audit") await loadAudit();
  if (id === "users") await loadUsers();
  if (id === "sync") await refreshSync();
  if (id === "settings") await loadSettings();
}

async function showModuleView(id) {
  const mod = moduleById(id);
  if (!mod) return showView("dashboard");
  activeView = "modules";
  activeModuleId = id;
  allViews().forEach((v) => { v.hidden = v.id !== "view-modules"; });
  setActiveNav("module/" + id);
  $("breadcrumb").textContent = `${GROUP_TITLES[mod.group] || mod.group} / ${mod.title}`;
  $("modTitle").textContent = mod.title;
  $("modDesc").textContent = mod.readOnly ? "عرض فقط — تُحدَّث الأرصدة من عمليات البيع والمخزون." : "البيانات محفوظة محليًا على هذا الجهاز وتسجَّل في سجل العمليات.";
  $("modForm").hidden = true;
  $("modMsg").textContent = "";
  $("modFilter").value = "";
  await loadModuleRows();
}

async function loadModuleRows() {
  if (!activeModuleId) return;
  const mod = moduleById(activeModuleId);
  try {
    const r = await api("/api/modules/" + encodeURIComponent(activeModuleId));
    moduleRows = r.items || [];
    moduleOptions = r.options || {};
    if (r.summary) moduleMeta.summary = r.summary;
    renderModuleActions();
    renderModuleTable();
    renderDashboard();
    if (currentUser?.role === "manager") loadAudit().catch(() => {});
  } catch (e) {
    setMsg("modMsg", e.message, false);
  }
}

function renderModuleActions() {
  const mod = moduleById(activeModuleId);
  const actions = (moduleMeta.actions || []).filter((a) => a.group === mod.group);
  const html = [];
  if (mod.editable && currentUser?.role === "manager") {
    html.push(`<button class="primary" type="button" data-form="create">+ إضافة</button>`);
  }
  for (const a of actions) {
    html.push(`<button class="ghost" type="button" data-action="${esc(a.id)}">${esc(a.title)}</button>`);
  }
  $("modActions").innerHTML = html.join("");
  $("modActions").querySelectorAll("[data-form=create]").forEach((b) => b.onclick = () => openModuleForm({ mode: "create" }));
  $("modActions").querySelectorAll("[data-action]").forEach((b) => b.onclick = () => openModuleForm({ mode: "action", actionId: b.getAttribute("data-action") }));
}

function renderModuleTable() {
  const mod = moduleById(activeModuleId);
  const filter = ($("modFilter").value || "").trim().toLowerCase();
  const rows = filter ? moduleRows.filter((r) => Object.values(r).some((v) => String(v ?? "").toLowerCase().includes(filter))) : moduleRows;
  $("modCount").textContent = `${rows.length} سجل`;
  const cols = mod.columns || [];
  const canEdit = mod.editable && currentUser?.role === "manager";
  $("modTableWrap").innerHTML = `<table class="data"><thead><tr>${cols.map((c) => `<th>${esc(colLabel(c))}</th>`).join("")}${canEdit ? "<th>إجراء</th>" : ""}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td title="${esc(fmtVal(r[c], c))}">${esc(fmtVal(r[c], c))}</td>`).join("")}
      ${canEdit ? `<td><button class="ghost" type="button" data-edit="${esc(r.id)}">تعديل</button></td>` : ""}</tr>`).join("")
      || `<tr><td colspan="${cols.length + (canEdit ? 1 : 0)}" class="muted" style="text-align:center;padding:20px">لا توجد سجلات بعد.</td></tr>`}</tbody></table>`;
  $("modTableWrap").querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => {
    const row = moduleRows.find((r) => r.id === b.getAttribute("data-edit"));
    if (row) openModuleForm({ mode: "edit", row });
  });
}

function fieldInput(f, val) {
  const id = "mf_" + f.key;
  const label = `<label>${esc(f.label)}${f.required ? " *" : ""}`;
  const opts = f.type === "select" ? (f.options || []).map((o) => `<option value="${esc(o)}" ${String(val) === String(o) ? "selected" : ""}>${esc(o)}</option>`).join("")
    : (moduleOptions[f.type] || []).map((o) => `<option value="${esc(o.id)}" ${String(val) === String(o.id) ? "selected" : ""}>${esc(o.label)}</option>`).join("");
  if (f.type === "select" || ["warehouse", "variant", "account", "employee", "contact"].includes(f.type)) {
    return `${label}<select id="${id}" data-key="${esc(f.key)}">${opts}</select></label>`;
  }
  if (f.type === "bool") {
    const checked = val === undefined ? !!f.default : (val === true || val === 1 || val === "1" || val === "true");
    return `<label class="inline"><input id="${id}" type="checkbox" data-key="${esc(f.key)}" data-bool="1" ${checked ? "checked" : ""} /> ${esc(f.label)}</label>`;
  }
  if (f.type === "textarea") {
    return `${label}<textarea id="${id}" rows="2" data-key="${esc(f.key)}">${esc(val ?? "")}</textarea></label>`;
  }
  const t = f.type === "number" ? "number" : f.type === "date" ? "date" : "text";
  return `${label}<input id="${id}" type="${t}" step="${t === "number" ? "any" : ""}" data-key="${esc(f.key)}" value="${esc(val ?? f.default ?? "")}" /></label>`;
}

function openModuleForm({ mode, actionId = null, row = null }) {
  const mod = moduleById(activeModuleId);
  let fields, title, submitLabel;
  if (mode === "action") {
    const def = (moduleMeta.actions || []).find((a) => a.id === actionId);
    if (!def) return;
    fields = def.fields; title = def.title; submitLabel = "تنفيذ";
  } else {
    fields = mod.fields || []; title = mode === "edit" ? `تعديل: ${mod.title}` : `إضافة: ${mod.title}`; submitLabel = "حفظ محليًا";
  }
  moduleFormState = { mode, actionId, row };
  $("modForm").hidden = false;
  $("modForm").innerHTML = `<div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(title)}</h3>
      <button class="ghost" type="button" id="mfCancel">إلغاء</button></div>
    <form id="mfForm"><div class="form-grid">${fields.map((f) => fieldInput(f, row ? row[f.key] : undefined)).join("")}</div>
      <div class="row"><button class="primary" type="submit">${esc(submitLabel)}</button></div></form>`;
  $("mfCancel").onclick = () => { $("modForm").hidden = true; };
  $("mfForm").onsubmit = async (e) => {
    e.preventDefault();
    const body = {};
    $("mfForm").querySelectorAll("[data-key]").forEach((inp) => {
      body[inp.getAttribute("data-key")] = inp.getAttribute("data-bool") ? inp.checked : inp.value;
    });
    try {
      let r;
      if (mode === "action") r = await api("/api/modules/actions/" + encodeURIComponent(actionId), { method: "POST", body });
      else if (mode === "edit") r = await api("/api/modules/" + encodeURIComponent(mod.id) + "/" + encodeURIComponent(row.id), { method: "PATCH", body });
      else r = await api("/api/modules/" + encodeURIComponent(mod.id), { method: "POST", body });
      $("modForm").hidden = true;
      setMsg("modMsg", mode === "action" ? "تم تنفيذ الإجراء محليًا ✅" : "تم الحفظ محليًا ✅", true);
      await loadModuleRows();
    } catch (err) { setMsg("modMsg", err.message, false); }
  };
}

function renderDashboard() {
  const s = moduleMeta?.summary;
  if (!s) return;
  const cards = [
    ["مبيعات اليوم", s.salesToday],
    ["أصناف الكتالوج", s.catalogItems],
    ["المستودعات", s.warehouses],
    ["أرصدة المخزون", s.stockRows],
    ["الحسابات المالية", s.accounts],
    ["جهات الاتصال", s.contacts],
    ["الموظفون النشطون", s.employees],
    ["أحداث معلّقة للمزامنة", s.outboxPending],
  ];
  $("dashCards").innerHTML = cards.map(([cap, val]) => `<div class="card"><div class="val">${esc(val ?? 0)}</div><div class="cap">${esc(cap)}</div></div>`).join("");
  const low = s.lowStock || [];
  $("dashLowStock").innerHTML = low.length
    ? low.map((x) => `<div class="item"><div><div class="name">${esc(x.name || x.variant_id)}</div><div class="meta">${esc(x.warehouse_id || "")}</div></div>
        <div class="meta">${esc(x.on_hand_qty)} / حد ${esc(x.min_qty)}</div></div>`).join("")
    : '<div class="muted small">لا توجد أصناف تحت الحد الأدنى.</div>';
  $("dashQuick").innerHTML = [
    `<button class="primary" type="button" data-go="pos">فتح نقطة البيع</button>`,
    `<button class="ghost" type="button" data-go="module/catalog.products">الأصناف والمنتجات</button>`,
    `<button class="ghost" type="button" data-go="module/inventory.stock">أرصدة المخزون</button>`,
    ...(currentUser?.role === "manager" ? [
      `<button class="ghost" type="button" data-go="module/inventory.movements">حركات/رصيد افتتاحي</button>`,
      `<button class="ghost" type="button" data-go="audit">سجل العمليات</button>`,
    ] : []),
  ].join("");
  $("dashQuick").querySelectorAll("[data-go]").forEach((b) => b.onclick = () => { location.hash = "#" + b.getAttribute("data-go"); });
  $("dashStatus").textContent = `آخر حالة مزامنة: ${$("syncBadge")?.textContent || "جاهز"} • "${currentUser?.name || ""}" (${currentUser?.role === "manager" ? "مدير" : "كاشير"})`;
}

async function initModules() {
  $("btnToggleNav").onclick = () => $("sidebar").classList.toggle("open");
  $("modFilter").addEventListener("input", renderModuleTable);
  window.addEventListener("hashchange", () => navigateFromHash().catch(() => {}));
  await loadModuleMeta();
  await navigateFromHash();
}

window.TadberModules = {
  init: initModules,
  refreshSummary: async () => { if (moduleMeta) await loadModuleMeta(); },
  refresh: async () => { await loadModuleMeta(); if (activeModuleId) await loadModuleRows(); else renderDashboard(); },
};
