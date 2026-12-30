// Dynamic local-first business modules and desktop sidebar (mirrors web-admin sections).
// All reads/writes go to the local Node/SQLite server; no Supabase/Vercel calls.
const GROUP_TITLES = {
  catalog: "الكتالوج",
  inventory: "المخزون",
  accounting: "المحاسبة",
  purchases: "المشتريات وذمم الموردين",
  crm: "إدارة العلاقات والمشاريع (CRM)",
  hr: "الموارد البشرية (HR)",
  notifications: "الإشعارات",
};
const CORE_NAV = [
  { id: "dashboard", label: "لوحة التحكم" },
  { id: "pos", label: "نقطة البيع (POS)" },
  { id: "reports", label: "التقارير" },
];
const MANAGER_NAV = [
  { id: "settings", label: "الإعدادات والترخيص" },
  { id: "store", label: "المتجر/طلبات الويب" },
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
  supplier: "المورد", bill: "الفاتورة", bill_date: "تاريخ الفاتورة", due_date: "تاريخ الاستحقاق",
  payment_date: "تاريخ السداد", opening_balance: "رصيد افتتاحي", total: "الإجمالي",
  method_name: "طريقة الدفع", notes: "ملاحظات", paid: "المدفوع", due: "المستحق",
  period_id: "الفترة", retained_earnings_account_id: "حساب الأرباح المحتجزة",
};

let moduleMeta = null;
let activeView = "dashboard";
let activeModuleId = null;
let moduleRows = [];
let moduleOptions = {};
let moduleFormState = null;
let activeRepTab = "overview";

function colLabel(k) { return COL_LABELS[k] || k; }
const BOOL_COLS = new Set(["is_active", "is_default", "allow_negative_stock"]);
function fmtVal(v, key) {
  if (v === null || v === undefined || v === "") return "—";
  if (BOOL_COLS.has(key)) return v === true || v === 1 || v === "1" ? "نعم" : "لا";
  return String(v);
}
function moduleById(id) { return (moduleMeta?.modules || []).find((m) => m.id === id); }
function featureEnabled(name) {
  const f = currentState?.activation?.features;
  if (!f || typeof f !== "object") return true;
  return f[name] === true;
}
function viewAllowed(id) {
  if (id === "reports") return featureEnabled("reports");
  if (id === "sync") return featureEnabled("cloud_sync");
  return true;
}

async function loadModuleMeta() {
  moduleMeta = await api("/api/modules/meta");
  renderSidebar();
  renderDashboard();
}

function navLink(id, label, kind = "view") {
  const href = kind === "module" ? `#module/${id}` : `#${id}`;
  return `<button type="button" class="side-link" data-nav="${esc(href.slice(1))}">${esc(label)}</button>`;
}

const OPEN_GROUPS = new Set();
let sideQuery = "";

function sidebarGroups() {
  const groups = [{ key: "core", title: "الرئيسية", items: CORE_NAV.filter((x) => viewAllowed(x.id)).map((x) => ({ nav: x.id, label: x.label })) }];
  const byGroup = new Map();
  for (const mod of moduleMeta?.modules || []) {
    if (!byGroup.has(mod.group)) byGroup.set(mod.group, []);
    byGroup.get(mod.group).push({ nav: `module/${mod.id}`, label: mod.title });
  }
  for (const [g, items] of byGroup) groups.push({ key: g, title: GROUP_TITLES[g] || g, items });
  if (currentUser?.role === "manager") {
    groups.push({ key: "admin", title: "الإدارة والتدقيق", items: MANAGER_NAV.filter((x) => viewAllowed(x.id)).map((x) => ({ nav: x.id, label: x.label })) });
  }
  return groups;
}

function renderSidebar() {
  const groups = sidebarGroups();
  const q = sideQuery.trim().toLowerCase();
  const filtered = groups.map((g) => ({
    ...g,
    items: q ? g.items.filter((i) => i.label.toLowerCase().includes(q) || g.title.toLowerCase().includes(q)) : g.items,
  })).filter((g) => g.items.length);
  $("sideNav").innerHTML = filtered.length ? filtered.map((g) => {
    const open = q ? true : (OPEN_GROUPS.has(g.key) || g.items.some((i) => isActiveNav(i.nav)));
    return `<div class="side-group-wrap ${open ? "open" : ""}" data-group="${esc(g.key)}">
      <button type="button" class="side-group-toggle" data-toggle-group="${esc(g.key)}" aria-expanded="${open}">
        <span>${esc(g.title)}</span><span class="caret">▼</span>
      </button>
      <div class="side-group" ${open ? "" : "hidden"}>${g.items.map((i) => navLink(i.nav, i.label)).join("")}</div>
    </div>`;
  }).join("") : '<div class="side-empty">لا يوجد قسم مطابق للبحث.</div>';
  $("sideNav").querySelectorAll("[data-toggle-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-toggle-group");
      if (OPEN_GROUPS.has(key)) OPEN_GROUPS.delete(key); else OPEN_GROUPS.add(key);
      renderSidebar();
    });
  });
  $("sideNav").querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      location.hash = "#" + btn.getAttribute("data-nav");
      $("sidebar").classList.remove("open");
    });
  });
  $("sideTenant").textContent = (config.currency_code ? `العملة: ${config.currency_code} • ` : "") + "تشغيل محلي بدون إنترنت";
}

function isActiveNav(nav) {
  return nav === activeView || nav === `module/${activeModuleId}`;
}

function initSidebarSearch() {
  const el = $("sideSearch");
  if (!el) return;
  el.addEventListener("input", () => { sideQuery = el.value; renderSidebar(); });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { el.value = ""; sideQuery = ""; renderSidebar(); }
  });
}

function allViews() {
  return [...document.querySelectorAll("#mainContent .view")];
}

function setActiveNav(key) {
  const groupKey = (sidebarGroups().find((g) => g.items.some((i) => i.nav === key)) || {}).key;
  if (groupKey) OPEN_GROUPS.add(groupKey);
  $("sideNav").querySelectorAll(".side-link").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-nav") === key);
  });
  $("sideNav").querySelectorAll(".side-group-wrap").forEach((wrap) => {
    const open = wrap.getAttribute("data-group") === groupKey || !!sideQuery.trim();
    wrap.classList.toggle("open", open);
    const body = wrap.querySelector(".side-group");
    if (body) body.hidden = !open;
    const toggle = wrap.querySelector(".side-group-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", String(open));
  });
}

async function navigateFromHash() {
  const raw = (location.hash || "").replace(/^#/, "");
  if (raw.startsWith("module/")) {
    const id = decodeURIComponent(raw.slice("module/".length));
    if (moduleById(id)) { await showModuleView(id); return; }
  }
  const managerViews = new Set(["settings", "sync", "users", "audit", "store"]);
  if (["dashboard", "pos", "reports", "settings", "sync", "users", "audit", "store"].includes(raw)) {
    if (!viewAllowed(raw) || (managerViews.has(raw) && currentUser?.role !== "manager")) { await showView("dashboard"); return; }
    await showView(raw); return;
  }
  await showView("dashboard");
}

async function showView(id) {
  if (!viewAllowed(id) || (MANAGER_NAV.some((x) => x.id === id) && currentUser?.role !== "manager")) id = "dashboard";
  activeView = id;
  activeModuleId = null;
  allViews().forEach((v) => { v.hidden = v.id !== "view-" + id; });
  setActiveNav(id);
  const names = { dashboard: "لوحة التحكم", pos: "نقطة البيع (POS)", reports: "التقارير", store: "المتجر/طلبات الويب", settings: "الإعدادات والترخيص", sync: "المزامنة والسحابة", users: "الحسابات المحلية", audit: "سجل العمليات (LOG)" };
  $("breadcrumb").textContent = names[id] || "تَدبير";
  $("sidebar").classList.remove("open");
  if (id === "dashboard") { await loadModuleMeta(); renderDashboard(); }
  if (id === "pos") await doSearch();
  if (id === "audit") await loadAudit();
  if (id === "users") await loadUsers();
  if (id === "sync") await refreshSync();
  if (id === "settings") await loadSettings();
  if (id === "reports") { setRepTab(activeRepTab); await loadReports(); }
  if (id === "store") await loadStoreView();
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
    setMsg("modMsg", friendlyError(e.message, "تعذّر تحميل بيانات القسم"), false);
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
  if (f.type === "select" || ["warehouse", "variant", "account", "employee", "contact", "supplier", "bill", "period"].includes(f.type)) {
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
      setMsg("modMsg", mode === "action" ? "تم تنفيذ الإجراء محليًا وتسجيله في سجل العمليات." : "تم الحفظ محليًا وتسجيله في سجل العمليات.", true);
      await loadModuleRows();
    } catch (err) { setMsg("modMsg", friendlyError(err.message, "تعذّر حفظ البيانات"), false); }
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


function fmtMoney(v){ const n=Number(v||0); return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
const REP_TAB_LABELS = { overview: "نظرة عامة", accounting: "المحاسبة", balances: "الذمم والموردين", checks: "فحوص الاتساق" };
const PAYMENT_LABELS = { cash: "نقدي", card: "بطاقة", sham_cash: "شام كاش", credit: "آجل", bank: "تحويل بنكي", wallet: "محفظة إلكترونية" };

function setRepTab(tab) {
  if (tab !== "overview" && currentUser?.role !== "manager") tab = "overview";
  activeRepTab = tab;
  document.querySelectorAll("#repTabs .tab").forEach((b) => {
    const t = b.getAttribute("data-rep-tab");
    b.classList.toggle("active", t === tab);
    b.setAttribute("aria-selected", t === tab ? "true" : "false");
  });
  document.querySelectorAll("#view-reports .rep-pane").forEach((p) => {
    p.hidden = p.id !== "repTab-" + tab;
  });
}

function repCell(v, c) {
  if (v === null || v === undefined || v === "") return "—";
  if (c.money) return fmtMoney(v);
  if (c.status) return c.status[v] ?? String(v);
  return String(v);
}

// Shared data-table renderer for every report: searchable, scrollable, with optional totals footer.
function repTable(cols, rows, opts = {}) {
  const q = ($("repFilter")?.value || "").trim().toLowerCase();
  const source = Array.isArray(rows) ? rows : [];
  const filtered = q ? source.filter((r) => Object.values(r).some((v) => String(v ?? "").toLowerCase().includes(q))) : source;
  const shown = filtered.slice(0, opts.limit || 200);
  const head = cols.map((c) => `<th class="${c.num || c.money ? "num" : ""}">${esc(c.label)}</th>`).join("");
  const body = shown.length ? shown.map((r) => `<tr>${cols.map((c) => {
    const warn = c.warnIf && c.warnIf(r) ? ' class="warn-cell"' : "";
    return `<td${warn}${c.num || c.money ? ' data-num="1"' : ""} title="${esc(repCell(r[c.key], c))}">${esc(repCell(r[c.key], c))}</td>`;
  }).join("")}</tr>`).join("")
    : `<tr><td colspan="${cols.length}" class="muted" style="text-align:center;padding:18px">${esc(q ? "لا توجد نتائج مطابقة للبحث." : (opts.empty || "لا توجد بيانات ضمن الفترة المحددة."))}</td></tr>`;
  const foot = (opts.total && !q) ? `<tfoot><tr>${cols.map((c) => `<td class="${c.num || c.money ? "num" : ""}"><b>${esc(repCell(opts.total[c.key], c))}</b></td>`).join("")}</tr></tfoot>` : "";
  const note = opts.note ? `<div class="rep-note">${esc(opts.note)}</div>` : "";
  return `<div class="table-wrap rep-table"><table class="data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table></div>${note}`;
}

function applyRepRange(preset) {
  const today = new Date().toISOString().slice(0, 10);
  let from = today, to = today;
  if (preset === "month") from = today.slice(0, 8) + "01";
  else if (preset === "30") { const d = new Date(); d.setUTCDate(d.getUTCDate() - 29); from = d.toISOString().slice(0, 10); }
  else if (preset === "all") { from = ""; to = ""; }
  if ($("repFrom")) $("repFrom").value = from;
  if ($("repTo")) $("repTo").value = to;
  loadReports();
}

function exportReportsCsv() {
  const pane = $("repTab-" + activeRepTab);
  if (!pane) return;
  const escCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const blocks = [];
  pane.querySelectorAll(".panel").forEach((panel) => {
    const title = panel.querySelector("h3")?.textContent?.trim() || "";
    panel.querySelectorAll("table.data").forEach((t) => {
      const lines = [];
      if (title) lines.push([title]);
      t.querySelectorAll("tr").forEach((tr) => {
        const cells = [...tr.querySelectorAll("th,td")].map((td) => td.textContent.trim());
        if (cells.length) lines.push(cells);
      });
      if (lines.length) blocks.push(lines.map((line) => line.map(escCsv).join(",")).join("\r\n"));
    });
  });
  if (!blocks.length) return setMsg("repMsg", "لا توجد جداول لتصديرها في هذا التبويب.", false);
  const blob = new Blob(["\ufeff" + blocks.join("\r\n\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `tadber-reports-${activeRepTab}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setMsg("repMsg", "تم تصدير جداول التبويب الحالي إلى CSV (متوافق مع Excel).", true);
}

async function loadReports(){
  const from = $("repFrom")?.value || '';
  const to = $("repTo")?.value || '';
  try{
    const r = await api('/api/reports/summary?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to));
    window.__lastReport = r;
    renderReportTables(r);
    setMsg('repMsg', 'تم تحديث التقارير محلياً ('+esc(r.range?.from||'الكل')+' → '+esc(r.range?.to||'الكل')+'). استخدم التبويبات والبحث لتصفية الجداول.', true);
  } catch(e){
    setMsg('repMsg', friendlyError(e.message, 'تعذّر تحميل التقارير'), false);
  }
}

function renderReportTables(r){
    const k = r.kpis || {};
    const cur = r.currency_code || '';
    const cards = [
      ['إجمالي المبيعات', fmtMoney(k.gross_sales||0) + ' ' + cur],
      ['عدد الفواتير', k.sales_count||0],
      ['متوسط الفاتورة', fmtMoney(k.avg_ticket||0)],
      ['المحصّل', fmtMoney(k.paid_sales||0)],
      ['ذمم العملاء', fmtMoney(k.receivables_due||0)],
      ['نواقص المخزون', k.low_stock_count||0],
    ];
    if(!r.limited){
      cards.push(['ذمم الموردين', fmtMoney(k.payables_due||0)]);
      cards.push(['صافي الدخل', fmtMoney(k.net_income||0)]);
    }
    $("repKpis").innerHTML = cards.map(([cap,val])=>`<div class="card"><div class="val">${esc(val)}</div><div class="cap">${esc(cap)}</div></div>`).join('');

    const salesByDay = r.charts?.sales_by_day || [];
    $("repSalesByDay").innerHTML = repTable(
      [{ key: "key", label: "التاريخ" }, { key: "value", label: "المبيعات", money: true }, { key: "count", label: "فواتير", num: true }],
      salesByDay,
      { total: { key: "إجمالي الفترة", value: salesByDay.reduce((a, x) => a + Number(x.value || 0), 0), count: salesByDay.reduce((a, x) => a + Number(x.count || 0), 0) } }
    );

    const topProducts = (r.charts?.top_products || []).map(x => ({ name: x.name || x.key, qty: x.qty, total: x.total }));
    $("repTopProducts").innerHTML = repTable(
      [{ key: "name", label: "الصنف" }, { key: "qty", label: "الكمية", num: true }, { key: "total", label: "الإجمالي", money: true }],
      topProducts,
      { total: { name: "الإجمالي", qty: topProducts.reduce((a, x) => a + Number(x.qty || 0), 0), total: topProducts.reduce((a, x) => a + Number(x.total || 0), 0) } }
    );

    const payMix = r.charts?.payment_mix || [];
    $("repPayMix").innerHTML = repTable(
      [{ key: "key", label: "طريقة الدفع", status: PAYMENT_LABELS }, { key: "value", label: "المبلغ", money: true }, { key: "count", label: "عدد", num: true }],
      payMix,
      { total: { key: "الإجمالي", value: payMix.reduce((a, x) => a + Number(x.value || 0), 0), count: payMix.reduce((a, x) => a + Number(x.count || 0), 0) } }
    );

    $("repLowStock").innerHTML = repTable(
      [{ key: "name", label: "الصنف" }, { key: "sku", label: "SKU" }, { key: "warehouse", label: "المستودع" }, { key: "on_hand_qty", label: "الرصيد", num: true }, { key: "min_qty", label: "الحد الأدنى", num: true }],
      r.tables?.low_stock || [],
      { empty: "لا توجد أصناف تحت الحد الأدنى." }
    );

    $("repRecentSales").innerHTML = repTable(
      [{ key: "day", label: "التاريخ" }, { key: "local_invoice_no", label: "رقم الفاتورة" }, { key: "customer_name", label: "العميل" }, { key: "total", label: "الإجمالي", money: true }, { key: "paid", label: "المدفوع", money: true }, { key: "due", label: "المتبقّي", money: true }],
      r.tables?.recent_sales || [],
      { empty: "لا توجد مبيعات ضمن الفترة المحددة." }
    );

    const ops = [
      { label: "إجمالي المبيعات (كل الأوقات)", value: fmtMoney(k.all_time_sales||0) + ' ' + cur },
      { label: "المرتجعات (عدد)", value: k.returns_count||0 },
      { label: "حالة الاتساق", value: r.consistency?.ok ? "سليم" : "يحتاج مراجعة" },
      { label: "قيمة المخزون (بيع)", value: fmtMoney(k.stock_value_sell||0) },
      { label: "الخصومات", value: fmtMoney(k.discounts||0) },
      { label: "الضرائب", value: fmtMoney(k.tax||0) },
      { label: "الربح الإجمالي", value: fmtMoney(k.gross_profit||0) },
    ];
    if(!r.limited){
      ops.push(
        { label: "قيمة المخزون (تكلفة)", value: fmtMoney(k.stock_value_cost||0) },
        { label: "صافي التدفق النقدي", value: fmtMoney(k.net_cash_flow||0) },
        { label: "سندات القبض", value: fmtMoney(k.receipts||0) },
        { label: "سندات الدفع", value: fmtMoney(k.payments||0) },
        { label: "إجمالي الإيرادات (حسب القيود)", value: fmtMoney(k.total_revenue||0) },
        { label: "إجمالي المصروفات (حسب القيود)", value: fmtMoney(k.total_expenses||0) },
        { label: "القيود (مدين / دائن)", value: fmtMoney(k.journal_debit||0) + ' / ' + fmtMoney(k.journal_credit||0) },
        { label: "منها متأخر الاستحقاق للموردين", value: fmtMoney(k.payables_overdue||0) },
        { label: "عدد الموردين", value: k.suppliers_count||0 },
        { label: "جهات اتصال CRM", value: k.contacts||0 },
        { label: "عروض مقبولة / إجمالية", value: (k.quotes_accepted||0) + ' / ' + (k.quotes||0) },
        { label: "الموظفون النشطون", value: k.employees_active||0 },
        { label: "إجمالي الرواتب", value: fmtMoney(k.payroll_total||0) },
        { label: "الإشعارات / Outbox معلّق", value: (k.notifications||0) + ' / ' + (k.outbox_pending||0) },
        { label: "أخطاء Outbox", value: k.outbox_error||0 }
      );
    }
    $("repOps").innerHTML = repTable([{ key: "label", label: "البند" }, { key: "value", label: "القيمة" }], ops)
      + '<div class="row" style="margin-top:8px">'
      + '<button class="ghost" type="button" data-go="module/accounting.journals">القيود اليومية</button>'
      + '<button class="ghost" type="button" data-go="module/inventory.stock">أرصدة المخزون</button>'
      + '<button class="ghost" type="button" data-go="module/purchases.bills">فواتير الموردين</button>'
      + '<button class="ghost" type="button" data-go="module/crm.quotes">عروض الأسعار</button>'
      + '<button class="ghost" type="button" data-go="module/hr.payroll">الرواتب</button>'
      + '</div>';
    $("repOps").querySelectorAll('[data-go]').forEach(b=> b.onclick=()=>{ location.hash = '#'+b.getAttribute('data-go'); });

    const checks = r.consistency?.checks||[];
    const checksEl = $("repChecks");
    if(checksEl) checksEl.innerHTML = repTable(
      [{ key: "id", label: "الفحص" }, { key: "status", label: "النتيجة", status: { true: "سليم ✓", false: "يحتاج مراجعة" } }, { key: "detail", label: "التفاصيل" }],
      checks.map(c => ({ id: c.id, status: c.ok, detail: c.detail || "" })),
      { warnIf: (row) => row.status === false, empty: "لا توجد فحوص." }
    );
    const badge = $("repConsistency");
    if(badge){ badge.textContent = r.consistency?.ok ? 'الاتساق: سليم' : 'الاتساق: يحتاج مراجعة'; badge.className = 'badge ' + (r.consistency?.ok ? 'ok':'err'); }

    document.querySelectorAll("#repTabs .tab").forEach((b) => {
      const t = b.getAttribute("data-rep-tab");
      const count = t === "checks" ? `${checks.filter(c=>c.ok).length}/${checks.length}` : t === "accounting" ? (r.accounting?.trial_balance?.rows||[]).length : t === "balances" ? (r.payables?.statements||[]).length : salesByDay.length;
      b.textContent = `${REP_TAB_LABELS[t] || t} (${count})`;
    });

    renderAging(r);
    renderCustomerStatements(r);
    if(!r.limited){
      renderIncomeStatement(r);
      renderBalanceSheet(r);
      renderTrialBalance(r);
      renderPeriodClose(r);
      renderPayables(r);
    }

}

function renderAging(r){
  const el = $("repAging");
  if(!el) return;
  const aging = (r.receivables?.buckets || []).map(b => ({ label: b.label, count: b.count, amount: b.amount }));
  const total = (r.receivables?.total_due ?? r.kpis?.receivables_due ?? 0);
  el.innerHTML = repTable(
    [{ key: "label", label: "فئة عمر الفاتورة" }, { key: "count", label: "عدد الفواتير", num: true }, { key: "amount", label: "المبلغ المستحق", money: true }],
    aging,
    { total: { label: "الإجمالي", count: aging.reduce((a, x) => a + Number(x.count || 0), 0), amount: total },
      note: "العمر محسوب من تاريخ الفاتورة حتى تاريخ «إلى»، والمستحق يُطرح منه المدفوع المسجّل في الفاتورة." }
  );
}

function renderCustomerStatements(r){
  const el = $("repCustomerStatements");
  if(!el) return;
  el.innerHTML = repTable(
    [{ key: "customer_name", label: "العميل" }, { key: "invoices", label: "فواتير", num: true }, { key: "last_day", label: "آخر فاتورة" }, { key: "gross", label: "إجمالي", money: true }, { key: "paid", label: "مدفوع", money: true }, { key: "due", label: "المستحق", money: true }],
    r.tables?.customer_statements || r.receivables?.statements || [],
    { empty: "لا توجد كشوفات عملاء/ذمم ضمن الفترة." }
  );
}

function renderPayables(r){
  const p = r.payables || {};
  const agingEl = $("repApAging");
  if(agingEl){
    const buckets = (p.buckets || []).map(b => ({ label: b.label, count: b.count, amount: b.amount }));
    agingEl.innerHTML = repTable(
      [{ key: "label", label: "فئة الاستحقاق" }, { key: "count", label: "عدد الفواتير", num: true }, { key: "amount", label: "المبلغ المستحق", money: true }],
      buckets,
      { total: { label: "الإجمالي", count: buckets.reduce((a, x) => a + Number(x.count || 0), 0), amount: p.total_due || 0 },
        note: `إجمالي المتأخر عن الاستحقاق: ${fmtMoney(p.overdue_due || 0)} حتى ${fmtShortTime(p.as_of) === "—" ? "اليوم" : fmtShortTime(p.as_of)}. يُحسب العمر من تاريخ الاستحقاق، ويُوزَّع السداد تلقائيًا على أقدم الفواتير ما لم تحدد فاتورة بعينها. البيانات محفوظة محليًا على هذا الجهاز.` }
    );
  }
  const billsEl = $("repApBills");
  if(billsEl){
    billsEl.innerHTML = repTable(
      [{ key: "no", label: "رقم الفاتورة" }, { key: "supplier_name", label: "المورد" }, { key: "bill_date", label: "تاريخ الفاتورة" }, { key: "due_date", label: "الاستحقاق" }, { key: "age_days", label: "العمر (يوم)", num: true }, { key: "due", label: "المستحق", money: true }, { key: "overdue", label: "الحالة", status: { true: "متأخرة", false: "داخل الأجل" } }],
      p.rows || [],
      { warnIf: (row) => row.overdue === true, empty: "لا توجد فواتير موردين غير مسددة." }
    );
  }
  const duesEl = $("repSupplierDues");
  if(duesEl){
    const s = p.summary || {};
    duesEl.innerHTML = repTable([{ key: "label", label: "البند" }, { key: "value", label: "القيمة" }], [
      { label: "عدد الموردين", value: s.supplier_count || 0 },
      { label: "فواتير الموردين", value: s.bills_count || 0 },
      { label: "إجمالي الفواتير", value: fmtMoney(s.bills_total || 0) },
      { label: "سندات السداد", value: s.payments_count || 0 },
      { label: "إجمالي السداد", value: fmtMoney(s.payments_total || 0) },
      { label: "أرصدة افتتاحية", value: fmtMoney(s.opening_balance || 0) },
      { label: "المستحق النهائي", value: fmtMoney(p.total_due || 0) },
    ]);
  }
  const stEl = $("repSupplierStatements");
  if(stEl){
    stEl.innerHTML = repTable(
      [{ key: "supplier_name", label: "المورد" }, { key: "bills", label: "فواتير", num: true }, { key: "payments", label: "سداد", num: true }, { key: "last_day", label: "آخر حركة" }, { key: "opening_balance", label: "افتتاحي", money: true }, { key: "bills_total", label: "الفواتير", money: true }, { key: "payments_total", label: "المدفوع", money: true }, { key: "due", label: "المستحق", money: true }],
      p.statements || [],
      { total: { supplier_name: "الإجمالي", due: p.total_due || 0 }, empty: "لا توجد كشوفات موردين بعد. أضف موردًا وفواتير من وحدة «المشتريات وذمم الموردين»." }
    );
  }
}

function renderPeriodClose(r){
  const el = $("repPeriodClose");
  if(!el) return;
  const c = r.accounting?.closing || {};
  const closed = r.accounting?.closed_period;
  const status = closed
    ? `فترة مغلقة تغطي النطاق: ${closed.name || ""} (${closed.start_date || ""} → ${closed.end_date || ""})`
    : "لا توجد فترة مغلقة تغطي النطاق المحدد";
  el.innerHTML = `<div class="rep-note">${esc(status)} • قيود الإغلاق المرحّلة للأرباح المحتجزة: ${c.posted ? `تم الترحيل (${c.entry_count} قيد، مدين ${fmtMoney(c.total_debit)} / دائن ${fmtMoney(c.total_credit)})` : "لم تُرحَّل بعد"}</div>`
    + repTable(
      [{ key: "entry_date", label: "التاريخ" }, { key: "no", label: "الرقم" }, { key: "description", label: "البيان" }, { key: "debit", label: "مدين", money: true }, { key: "credit", label: "دائن", money: true }],
      c.entries || [],
      { total: { entry_date: "الإجمالي", debit: c.total_debit || 0, credit: c.total_credit || 0 },
        note: "لتنفيذ الإغلاق النهائي: أغلق الفترة من «الفترات المالية» ثم نفّذ إجراء «إغلاق فترة وتحويل النتيجة» مع اختيار حساب الأرباح المحتجزة. تُستبعد قيود الإغلاق من قائمة الدخل لمنع تكرارها، وكل قيد يُسجَّل في LOG." }
    )
    + '<div class="row" style="margin-top:8px"><button class="ghost" type="button" data-go="module/accounting.periods">الفترات المالية</button><button class="ghost" type="button" data-go="module/accounting.accounts">شجرة الحسابات</button></div>';
  el.querySelectorAll('[data-go]').forEach(b=> b.onclick=()=>{ location.hash = '#'+b.getAttribute('data-go'); });
}

function renderIncomeStatement(r){
  const el = $("repIncomeStatement");
  if(!el) return;
  const stmt = r.accounting?.income_statement || { rows:[], total_revenue:0, total_expenses:0, net_income:0 };
  const rows = (stmt.rows||[]).filter(x=>Math.abs(Number(x.amount||0))>0.0001);
  const closed = r.accounting?.closed_period;
  const head = `<div class="rep-note">صافي الدخل: <b>${fmtMoney(stmt.net_income)} ${esc(r.currency_code||'')}</b> • إجمالي الإيرادات ${fmtMoney(stmt.total_revenue)} • إجمالي المصروفات ${fmtMoney(stmt.total_expenses)}${closed ? ' • فترة مقفلة: ' + esc(closed.name || '') : ''}</div>`;
  el.innerHTML = head + repTable(
    [{ key: "code", label: "الرمز" }, { key: "name", label: "الحساب" }, { key: "type", label: "النوع", status: { revenue: "إيراد", expense: "مصروف" } }, { key: "amount", label: "المبلغ", money: true }],
    rows,
    { total: { code: "", name: "صافي الدخل", type: "", amount: stmt.net_income || 0 } }
  );
}

function renderBalanceSheet(r){
  const el = $("repBalanceSheet");
  if(!el) return;
  const b = r.accounting?.balance_sheet || {};
  el.innerHTML = repTable([{ key: "label", label: "البند" }, { key: "value", label: "المبلغ" }], [
    { label: "الأصول", value: fmtMoney(b.assets) },
    { label: "الخصوم", value: fmtMoney(b.liabilities) },
    { label: "حقوق الملكية", value: fmtMoney(b.equity) },
    { label: "صافي الدخل الجاري (ضمن حقوق الملكية)", value: fmtMoney(b.net_income_from_accounts) },
    { label: "الخصوم + حقوق الملكية", value: fmtMoney(b.liabilities_and_equity) },
    { label: "الحالة", value: b.balanced ? "متوازنة" : "غير متوازنة" },
  ], { warnIf: (row) => row.label === "الحالة" && !b.balanced });
}

function renderTrialBalance(r){
  const tb = r.accounting?.trial_balance || { rows:[], total_debit:0, total_credit:0, balanced:true };
  const summary = $("repTrialSummary");
  if(summary){ summary.textContent = 'ميزان المراجعة: ' + (tb.balanced ? 'متوازن' : 'غير متوازن — راجع القيود'); summary.className = 'badge ' + (tb.balanced ? 'ok':'err'); }
  const el = $("repTrialBalance");
  if(el){
    el.innerHTML = repTable(
      [{ key: "code", label: "الرمز" }, { key: "name", label: "الحساب" }, { key: "opening_balance", label: "افتتاحي", money: true }, { key: "period_debit", label: "مدين", money: true }, { key: "period_credit", label: "دائن", money: true }, { key: "closing_balance", label: "ختامي", money: true }],
      tb.rows || [],
      { total: { code: "", name: "الإجمالي", period_debit: tb.total_debit, period_credit: tb.total_credit },
        empty: "لا توجد حسابات بعد. أضف حسابات من شجرة الحسابات." }
    );
  }
  const sel = $("repLedgerAccount");
  if(sel){
    const prev = sel.value;
    sel.innerHTML = '<option value="">اختر حسابًا لكشفه...</option>' + (tb.rows||[]).map(x=>`<option value="${esc(x.id)}" ${x.id===prev?'selected':''}>${esc(x.code||'')} — ${esc(x.name||'')}</option>`).join('');
  }
}

async function loadAccountLedger(){
  const id = $("repLedgerAccount")?.value || '';
  const el = $("repLedger");
  if(!el) return;
  if(!id){ el.innerHTML = '<div class="muted small">اختر حسابًا أولًا.</div>'; return; }
  const from = $("repFrom")?.value || '';
  const to = $("repTo")?.value || '';
  try{
    const r = await api('/api/reports/account-ledger?account_id='+encodeURIComponent(id)+'&from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to));
    window.__lastLedger = r;
    renderAccountLedgerTable(r);
  }catch(e){ el.innerHTML = '<div class="msg err">'+esc(friendlyError(e.message, 'تعذّر تحميل كشف الحساب'))+'</div>'; }
}

function renderAccountLedgerTable(r){
  const el = $("repLedger");
  if(!el) return;
  el.innerHTML = `<div class="rep-note">كشف ${esc(r.account?.code||'')} — ${esc(r.account?.name||'')} • افتتاحي ${fmtMoney(r.opening_balance)} → ختامي ${fmtMoney(r.closing_balance)}</div>`
    + repTable(
      [{ key: "day", label: "التاريخ" }, { key: "kind", label: "النوع", status: { voucher: "سند", closing: "إغلاق", journal: "قيد" } }, { key: "no", label: "المرجع" }, { key: "description", label: "البيان" }, { key: "debit", label: "مدين", money: true }, { key: "credit", label: "دائن", money: true }, { key: "balance", label: "الرصيد", money: true }],
      r.entries || [],
      { empty: "لا توجد حركات ضمن الفترة." }
    );
}

function printReports(){
  const r = window.__lastReport;
  if(!r) return setMsg('repMsg','حمّل التقارير أولاً.', false);
  const w = window.open('', '_blank');
  if(!w) return;
  const table = (title, cols, rows) => {
    if (!rows || !rows.length) return "";
    return `<h3>${esc(title)}</h3><table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>${cols.map(c=>`<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(x=>`<tr>${cols.map(c=>`<td>${esc(repCell(x[c.key], c))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  };
  const k = r.kpis || {};
  const p = r.payables || {};
  const limited = !!r.limited;
  w.document.write('<html dir="rtl"><head><meta charset="utf-8"><title>تقرير تدبير</title></head><body style="font-family:Tahoma,Arial;padding:20px">');
  w.document.write('<h2>تقرير تدبير</h2><div>الفترة: '+esc(r.range?.from||'الكل')+' → '+esc(r.range?.to||'الكل')+' | العملة: '+esc(r.currency_code||'')+'</div>');
  w.document.write('<h3>المؤشرات</h3><ul>');
  const kpis = [['إجمالي المبيعات',fmtMoney(k.gross_sales)],['عدد الفواتير',k.sales_count],['متوسط الفاتورة',fmtMoney(k.avg_ticket)],['المحصّل',fmtMoney(k.paid_sales)],['ذمم العملاء',fmtMoney(k.receivables_due)],['الربح الإجمالي',fmtMoney(k.gross_profit)],['قيمة المخزون',fmtMoney(k.stock_value_sell)],['نواقص المخزون',k.low_stock_count]];
  if (!limited) kpis.push(['صافي الدخل',fmtMoney(k.net_income)],['ذمم الموردين',fmtMoney(k.payables_due)],['متأخر الاستحقاق للموردين',fmtMoney(k.payables_overdue)]);
  kpis.forEach(([a,b])=>w.document.write('<li>'+esc(a)+': '+esc(b)+'</li>'));
  w.document.write('</ul>');
  w.document.write(table('المبيعات حسب اليوم', [{key:'key',label:'التاريخ'},{key:'value',label:'المبيعات',money:true},{key:'count',label:'فواتير'}], r.charts?.sales_by_day));
  w.document.write(table('أفضل المنتجات', [{key:'name',label:'الصنف'},{key:'qty',label:'الكمية'},{key:'total',label:'الإجمالي',money:true}], (r.charts?.top_products||[]).map(x=>({name:x.name||x.key,qty:x.qty,total:x.total}))));
  w.document.write(table('توزيع طرق الدفع', [{key:'key',label:'طريقة الدفع',status:PAYMENT_LABELS},{key:'value',label:'المبلغ',money:true}], r.charts?.payment_mix));
  w.document.write(table('نواقص المخزون', [{key:'name',label:'الصنف'},{key:'sku',label:'SKU'},{key:'warehouse',label:'المستودع'},{key:'on_hand_qty',label:'الرصيد'},{key:'min_qty',label:'الحد الأدنى'}], r.tables?.low_stock));
  w.document.write(table('أحدث المبيعات', [{key:'day',label:'التاريخ'},{key:'local_invoice_no',label:'رقم الفاتورة'},{key:'customer_name',label:'العميل'},{key:'total',label:'الإجمالي',money:true},{key:'paid',label:'المدفوع',money:true},{key:'due',label:'المتبقّي',money:true}], r.tables?.recent_sales));
  if (!limited) {
    const stmt = r.accounting?.income_statement || {};
    w.document.write('<h3>قائمة الدخل</h3><ul><li>إجمالي الإيرادات: '+fmtMoney(stmt.total_revenue)+'</li><li>إجمالي المصروفات: '+fmtMoney(stmt.total_expenses)+'</li><li>صافي الدخل: '+fmtMoney(stmt.net_income)+'</li></ul>');
    w.document.write(table('تفاصيل قائمة الدخل', [{key:'code',label:'الرمز'},{key:'name',label:'الحساب'},{key:'type',label:'النوع',status:{revenue:'إيراد',expense:'مصروف'}},{key:'amount',label:'المبلغ',money:true}], (stmt.rows||[]).filter(x=>Math.abs(Number(x.amount||0))>0.0001)));
    const tb = r.accounting?.trial_balance || {};
    w.document.write(table('ميزان المراجعة', [{key:'code',label:'الرمز'},{key:'name',label:'الحساب'},{key:'opening_balance',label:'افتتاحي',money:true},{key:'period_debit',label:'مدين',money:true},{key:'period_credit',label:'دائن',money:true},{key:'closing_balance',label:'ختامي',money:true}], tb.rows));
    if (tb.rows?.length) w.document.write('<div>الإجمالي: مدين '+fmtMoney(tb.total_debit)+' / دائن '+fmtMoney(tb.total_credit)+'</div>');
    const closing = r.accounting?.closing || {};
    w.document.write(table('قيود الإغلاق', [{key:'entry_date',label:'التاريخ'},{key:'no',label:'الرقم'},{key:'description',label:'البيان'},{key:'debit',label:'مدين',money:true},{key:'credit',label:'دائن',money:true}], closing.entries));
    w.document.write(table('أعمار ذمم العملاء', [{key:'label',label:'الفئة'},{key:'count',label:'فواتير'},{key:'amount',label:'المبلغ',money:true}], r.receivables?.buckets));
    w.document.write(table('كشوفات العملاء', [{key:'customer_name',label:'العميل'},{key:'invoices',label:'فواتير'},{key:'gross',label:'إجمالي',money:true},{key:'paid',label:'مدفوع',money:true},{key:'due',label:'المستحق',money:true}], r.receivables?.statements));
    if (p.total_due != null) {
      w.document.write('<h3>ذمم الموردين</h3><ul><li>إجمالي المستحق: '+fmtMoney(p.total_due)+'</li><li>متأخر الاستحقاق: '+fmtMoney(p.overdue_due)+'</li></ul>');
      w.document.write(table('أعمار ذمم الموردين', [{key:'label',label:'فئة الاستحقاق'},{key:'count',label:'فواتير'},{key:'amount',label:'المبلغ',money:true}], p.buckets));
      w.document.write(table('فواتير الموردين غير المسددة', [{key:'no',label:'رقم الفاتورة'},{key:'supplier_name',label:'المورد'},{key:'due_date',label:'الاستحقاق'},{key:'age_days',label:'العمر'},{key:'due',label:'المستحق',money:true}], p.rows));
      w.document.write(table('كشوفات الموردين', [{key:'supplier_name',label:'المورد'},{key:'bills',label:'فواتير'},{key:'payments',label:'سداد'},{key:'opening_balance',label:'افتتاحي',money:true},{key:'bills_total',label:'الفواتير',money:true},{key:'payments_total',label:'المدفوع',money:true},{key:'due',label:'المستحق',money:true}], p.statements));
    }
    w.document.write(table('فحوص الاتساق', [{key:'id',label:'الفحص'},{key:'status',label:'النتيجة',status:{true:'سليم',false:'مراجعة'}},{key:'detail',label:'التفاصيل'}], (r.consistency?.checks||[]).map(x=>({id:x.id,status:x.ok,detail:x.detail||''}))));
  }
  w.document.write('<p style="color:#666;font-size:12px">مصدر البيانات: قاعدة البيانات المحلية على هذا الجهاز. تحتفظ الفواتير القديمة بسعر الصنف وقت البيع ولا تتأثر بتغيير أسعار الصرف لاحقًا.</p>');
  w.document.write('<script>window.print()<\/script></body></html>');
  w.document.close();
}


async function loadStoreView(){
  const cloudOn = featureEnabled('cloud_sync');
  if ($('btnPublishStore')) $('btnPublishStore').hidden = !cloudOn;
  if ($('btnPullWebOrders')) $('btnPullWebOrders').hidden = !cloudOn;
  try{
    const r = await api('/api/store/orders');
    renderWebOrders(r.items||[]);
    setMsg('storeMsg','جاهز. الطلبات المسحوبة: '+((r.items||[]).length), true);
  }catch(e){ setMsg('storeMsg', friendlyError(e.message, 'تعذّر تحميل طلبات الويب'), false); }
}
function renderWebOrders(items){
  const el=$('webOrdersList'); if(!el) return;
  if(!items.length){ el.innerHTML='<div class="muted small">لا توجد طلبات ويب مسحوبة بعد.</div>'; return; }
  el.innerHTML = items.map(o=>{
    const lines=(o.lines||[]).map(l=>esc(l.name||l.sku||l.variant_id)+' × '+esc(l.qty)).join('، ');
    const status = o.status==='processed' ? '<span class="badge ok">تم تحويله</span>' : '<span class="badge warn">جديد</span>';
    const btn = o.status==='processed' ? '' : '<button class="primary" type="button" data-process="'+esc(o.id)+'">تحويل إلى فاتورة محلية</button>';
    return '<div class="item"><div><div class="name">#'+esc(String(o.id).slice(0,8))+' — '+esc(o.customer_name||'')+' ('+esc(o.customer_phone||'')+')</div><div class="meta">'+esc(o.created_at||'')+' | '+esc(o.currency_code||'')+' '+esc(o.total)+'</div><div class="small muted">'+lines+'</div></div><div class="row">'+status+btn+'</div></div>';
  }).join('');
  el.querySelectorAll('[data-process]').forEach(b=> b.onclick = async ()=>{
    b.disabled=true;
    try{
      const r = await api('/api/store/orders/process', {method:'POST', body: JSON.stringify({order_id:b.getAttribute('data-process')})});
      setMsg('storeMsg', r.duplicate ? 'هذا الطلب محوّل مسبقًا إلى فاتورة محلية، لم يُكرَّر التسجيل.' : 'تم تحويل الطلب إلى فاتورة محلية وتحديث المخزون والتقارير.', true);
      renderWebOrders(r.items||[]);
      await refreshSync().catch(()=>{});
    }catch(e){ setMsg('storeMsg', friendlyError(e.message, 'تعذّر تحويل الطلب إلى فاتورة محلية'), false); b.disabled=false; }
  });
}
async function publishStoreSnapshot(){
  const btn=$('btnPublishStore'); if(btn) btn.disabled=true;
  setMsg('storeMsg','جارٍ نشر الكتالوج والتقارير للمتجر الإلكتروني...', true);
  try{
    const r = await api('/api/store/publish-snapshot', {method:'POST', body:'{}'});
    setMsg('storeMsg','تم النشر بنجاح — المنتجات المنشورة: '+(r.published||0)+' | العملة: '+(r.currency_code||''), true);
  }catch(e){ setMsg('storeMsg', friendlyError(e.message, 'تعذّر نشر الكتالوج — تحقق من ربط السحابة'), false); }
  finally{ if(btn) btn.disabled=false; }
}
async function pullWebOrders(){
  const btn=$('btnPullWebOrders'); if(btn) btn.disabled=true;
  setMsg('storeMsg','جارٍ سحب طلبات الويب...', true);
  try{
    const r = await api('/api/store/pull-orders', {method:'POST', body:'{}'});
    renderWebOrders(r.items||[]);
    setMsg('storeMsg','تم سحب الطلبات — الجديدة: '+(r.imported||0)+' | المفحوصة: '+(r.checked||0), true);
  }catch(e){ setMsg('storeMsg', friendlyError(e.message, 'تعذّر سحب طلبات الويب'), false); }
  finally{ if(btn) btn.disabled=false; }
}
async function initModules() {
  $("btnToggleNav").onclick = () => $("sidebar").classList.toggle("open");
  initSidebarSearch();
  initMainSearch();
  $("modFilter").addEventListener("input", renderModuleTable);
  if ($("btnLoadReports")) $("btnLoadReports").onclick = () => loadReports();
  if ($("btnPrintReports")) $("btnPrintReports").onclick = () => printReports();
  if ($("btnExportReports")) $("btnExportReports").onclick = () => exportReportsCsv();
  if ($("btnLoadLedger")) $("btnLoadLedger").onclick = () => loadAccountLedger();
  if ($("repFilter")) {
    const rerender = () => {
      if (window.__lastReport) renderReportTables(window.__lastReport);
      if (window.__lastLedger) renderAccountLedgerTable(window.__lastLedger);
    };
    $("repFilter").addEventListener("input", rerender);
    $("repFilter").addEventListener("keydown", (e) => {
      if (e.key === "Escape") { $("repFilter").value = ""; rerender(); }
    });
  }
  document.querySelectorAll("#repTabs .tab").forEach((b) => b.onclick = () => setRepTab(b.getAttribute("data-rep-tab")));
  document.querySelectorAll("[data-rep-range]").forEach((b) => b.onclick = () => applyRepRange(b.getAttribute("data-rep-range")));
  if ($("btnPublishStore")) $("btnPublishStore").onclick = () => publishStoreSnapshot();
  if ($("btnPullWebOrders")) $("btnPullWebOrders").onclick = () => pullWebOrders();
  // default report range: current month
  const today = new Date().toISOString().slice(0,10);
  if ($("repFrom") && !$("repFrom").value) $("repFrom").value = today.slice(0,8) + '01';
  if ($("repTo") && !$("repTo").value) $("repTo").value = today;
  window.addEventListener("hashchange", () => navigateFromHash().catch(() => {}));
  setRepTab(activeRepTab);
  await loadModuleMeta();
  await navigateFromHash();
}

function friendlyError(raw, fallback = "تعذّر إتمام العملية") {
  const msg = String(raw || "");
  if (!msg) return fallback;
  const rules = [
    [/activation|تنشيط|مفتاح/i, "التطبيق غير مُنشَّط أو انتهى مفتاحه. راجع مالك النظام أو استورد أمر ترخيص جديدًا من الإعدادات."],
    [/HTTP 401|انتهت الجلسة|غير مصرّح|unauthorized/i, "انتهت جلسة الدخول. سجّل الدخول من جديد للمتابعة."],
    [/403|صلاحية|forbidden|manager only/i, "هذه العملية متاحة للمدير فقط."],
    [/SQLITE_CONSTRAINT|UNIQUE constraint|FOREIGN KEY/i, "البيانات المدخلة مكررة أو مرتبطة بسجلات أخرى. تحقق من الحقول وحاول مجددًا."],
    [/closed|فترة مغلقة|مغلقة/i, "لا يمكن تعديل هذه البيانات لأن الفترة المحاسبية مغلقة."],
    [/insufficient|الكمية|المخزون غير كافٍ|out of stock/i, "الكمية المطلوبة غير متوفرة في المخزون."],
    [/fetch|network|ECONNREFUSED| Failed to fetch|تعذّر الاتصال/i, "تعذّر الاتصال بالخادم المحلي. تأكد من تشغيل التطبيق ثم أعد المحاولة."],
    [/HTTP 5\d\d|internal server/i, "حدث خطأ داخل نظام التطبيق المحلي. راجع سجل العمليات أو أعد التشغيل."],
  ];
  for (const [re, text] of rules) if (re.test(msg)) return text;
  if (/^HTTP \d+$/.test(msg)) return `${fallback} (رمز الاستجابة ${msg.replace("HTTP ", "")})`;
  return msg.replace(/\b(Error|TypeError|SyntaxError):\s*/gi, "").trim() || fallback;
}

function fmtShortTime(v) {
  if (!v) return "—";
  const s = String(v);
  const m = s.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/);
  if (m) return s.slice(0, 10) + " " + m[1];
  return s;
}

function initMainSearch() {
  const input = $("mainSearch");
  const box = $("mainSearchResults");
  if (!input || !box) return;
  let hits = [];
  const close = () => { box.hidden = true; box.innerHTML = ""; };
  const go = (nav) => { location.hash = "#" + nav; $("sidebar").classList.remove("open"); close(); input.value = ""; };
  const run = async () => {
    const q = input.value.trim();
    if (!q) return close();
    const needle = q.toLowerCase();
    hits = [];
    for (const g of sidebarGroups()) {
      if (g.title.toLowerCase().includes(needle)) hits.push({ nav: g.items[0]?.nav, label: g.title, meta: "مجموعة أقسام" });
      for (const i of g.items) if (i.label.toLowerCase().includes(needle)) hits.push({ nav: i.nav, label: i.label, meta: g.title });
    }
    if (currentUser?.role === "manager") {
      try {
        const r = await api("/api/modules/inventory.stock");
        for (const v of (r.items || []).filter((x) => String(x.name || x.sku || "").toLowerCase().includes(needle)).slice(0, 6)) {
          hits.push({ nav: "module/inventory.stock", label: `${v.name || v.sku} (${v.warehouse || "—"})`, meta: "أرصدة المخزون" });
        }
      } catch {}
    }
    hits = hits.slice(0, 12);
    box.innerHTML = hits.length ? hits.map((h, idx) => `<button type="button" data-hit="${idx}">${esc(h.label)}<span class="meta">${esc(h.meta)}</span></button>`).join("") : '<div class="empty">لا توجد نتائج مطابقة.</div>';
    box.hidden = false;
    box.querySelectorAll("[data-hit]").forEach((b) => b.onclick = () => go(hits[Number(b.getAttribute("data-hit"))].nav));
  };
  let timer = null;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 160); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { input.value = ""; close(); }
    if (e.key === "Enter" && hits.length) go(hits[0].nav);
  });
  document.addEventListener("click", (e) => { if (!box.contains(e.target) && e.target !== input) close(); });
}

window.TadberModules = {
  friendlyError,
  fmtShortTime,
  init: initModules,
  refreshSummary: async () => { if (moduleMeta) await loadModuleMeta(); },
  refresh: async () => { await loadModuleMeta(); if (activeModuleId) await loadModuleRows(); else renderDashboard(); },
};
