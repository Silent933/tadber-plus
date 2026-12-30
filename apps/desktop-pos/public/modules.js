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

function renderSidebar() {
  const groups = [{ title: "الرئيسية", items: CORE_NAV.filter((x) => viewAllowed(x.id)).map((x) => navLink(x.id, x.label)) }];
  const byGroup = new Map();
  for (const mod of moduleMeta.modules || []) {
    if (!byGroup.has(mod.group)) byGroup.set(mod.group, []);
    byGroup.get(mod.group).push(navLink(mod.id, mod.title, "module"));
  }
  for (const [g, items] of byGroup) groups.push({ title: GROUP_TITLES[g] || g, items });
  if (currentUser?.role === "manager") {
    groups.push({ title: "الإدارة والتدقيق", items: MANAGER_NAV.filter((x) => viewAllowed(x.id)).map((x) => navLink(x.id, x.label)) });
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
  if (id === "reports") await loadReports();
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


function fmtMoney(v){ const n=Number(v||0); return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function repBarRows(items, valueKey='value', labelKey='key', money=true){
  const max = Math.max(1, ...items.map(x=>Number(x[valueKey]||0)));
  return items.length ? items.map(x=>{
    const v=Number(x[valueKey]||0); const pct=Math.round((v/max)*100);
    return `<div class="item" style="align-items:center"><div style="flex:1"><div class="name">${esc(x[labelKey] ?? x.name ?? '')}</div><div style="background:#eef2f7;border-radius:999px;height:8px;margin-top:6px;overflow:hidden"><div style="width:${pct}%;height:8px;background:#0b6bcb"></div></div></div><div class="meta" style="min-width:90px;text-align:left">${money?fmtMoney(v):esc(v)}</div></div>`;
  }).join('') : '<div class="muted small">لا توجد بيانات ضمن الفترة.</div>';
}

async function loadReports(){
  const from = $("repFrom")?.value || '';
  const to = $("repTo")?.value || '';
  try{
    const r = await api('/api/reports/summary?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to));
    window.__lastReport = r;
    const k = r.kpis || {};
    const cards = [
      ['?????? ????????', fmtMoney(k.gross_sales||0) + ' ' + (r.currency_code||'')],
      ['??? ????????', k.sales_count||0],
      ['????? ????????', fmtMoney(k.avg_ticket||0)],
      ['??????', fmtMoney(k.paid_sales||0)],
      ['?????/??????? ??? ???????', fmtMoney(k.receivables_due||0)],
      ['????????', fmtMoney(k.discounts||0)],
      ['???????', fmtMoney(k.tax||0)],
      ['???? ????? ????????', fmtMoney(k.gross_profit||0)],
      ['???? ??????? (???)', fmtMoney(k.stock_value_sell||0)],
      ['????? ???????', k.low_stock_count||0],
    ];
    if(!r.limited){
      cards.push(['???? ??????? (?????)', fmtMoney(k.stock_value_cost||0)]);
      cards.push(['???? ???????', fmtMoney(k.net_cash_flow||0)]);
      cards.push(['?????????', fmtMoney(k.receipts||0)]);
      cards.push(['?????????', fmtMoney(k.payments||0)]);
      cards.push(['?????? ????????? (????? ?????)', fmtMoney(k.total_revenue||0)]);
      cards.push(['?????? ????????? (????? ?????)', fmtMoney(k.total_expenses||0)]);
      cards.push(['???? ?????', fmtMoney(k.net_income||0)]);
      cards.push(['???? ????? CRM', k.contacts||0]);
      cards.push(['???? ??????? ????????/????', (k.quotes_accepted||0)+' / '+(k.quotes||0)]);
      cards.push(['?????? ?????', k.employees_active||0]);
      cards.push(['?????? ???????', fmtMoney(k.payroll_total||0)]);
      cards.push(['???????/Outbox ?????', (k.notifications||0)+' / '+(k.outbox_pending||0)]);
    }
    $("repKpis").innerHTML = cards.map(([cap,val])=>`<div class=\"card\"><div class=\"val\">${esc(val)}</div><div class=\"cap\">${esc(cap)}</div></div>`).join('');

    $("repSalesByDay").innerHTML = repBarRows(r.charts?.sales_by_day||[], 'value','key', true);
    $("repTopProducts").innerHTML = repBarRows((r.charts?.top_products||[]).map(x=>({key:x.name||x.key, value:x.total, qty:x.qty})), 'value','key', true);
    $("repPayMix").innerHTML = repBarRows(r.charts?.payment_mix||[], 'value','key', true);

    const low = r.tables?.low_stock||[];
    $("repLowStock").innerHTML = low.length ? low.map(x=>`<div class=\"item\"><div><div class=\"name\">${esc(x.name)}</div><div class=\"meta\">${esc(x.warehouse||'')} ${x.sku?('| '+esc(x.sku)) : ''}</div></div><div class="meta">${esc(x.on_hand_qty)} / ?? ${esc(x.min_qty)}</div></div>`).join('') : '<div class="muted small">?? ???? ?????.</div>';

    const sales = r.tables?.recent_sales||[];
    $("repRecentSales").innerHTML = sales.length ? sales.map(x=>`<div class=\"item\"><div><div class=\"name\">${esc(x.local_invoice_no||x.id)}</div><div class=\"meta\">${esc(x.day||'')} ? ${esc(x.customer_name||'-')} ? ????? ${fmtMoney(x.due||0)}</div></div><div class=\"meta\">${fmtMoney(x.total)} ${esc(x.currency_code||'')}</div></div>`).join('') : '<div class="muted small">?? ???? ?????? ??? ??????.</div>';

    const ops = [];
    ops.push(['???????? (?? ?????)', fmtMoney(k.all_time_sales||0)+' '+(r.currency_code||'')]);
    ops.push(['????????? (???)', k.returns_count||0]);
    ops.push(['???? ???????', r.consistency?.ok ? '???? ?' : '???? ?????']);
    if(!r.limited){
      ops.push(['?????? (????/????)', fmtMoney(k.journal_debit||0)+' / '+fmtMoney(k.journal_credit||0)]);
      ops.push(['????? Outbox', k.outbox_error||0]);
      ops.push(['??? ?????????', k.notifications||0]);
    }
    $("repOps").innerHTML = ops.map(([a,b])=>`<div class=\"item\"><div class=\"name\">${esc(a)}</div><div class=\"meta\">${esc(b)}</div></div>`).join('');
    $("repOps").innerHTML += '<div class="row" style="margin-top:8px">'
      + '<button class="ghost" type="button" data-go="module/accounting.journals">??????</button>'
      + '<button class="ghost" type="button" data-go="module/inventory.stock">???????</button>'
      + '<button class="ghost" type="button" data-go="module/crm.quotes">???? ???????</button>'
      + '<button class="ghost" type="button" data-go="module/hr.payroll">???????</button>'
      + '</div>';
    $("repOps").querySelectorAll('[data-go]').forEach(b=> b.onclick=()=>{ location.hash = '#'+b.getAttribute('data-go'); });

    const checks = r.consistency?.checks||[];
    const checksEl = $("repChecks");
    if(checksEl) checksEl.innerHTML = checks.length ? checks.map(c=>`<div class=\"item\"><div><div class=\"name\">${esc(c.id)}</div><div class=\"meta\">${esc(c.detail||'')}</div></div><span class=\"badge ${c.ok?'ok':'warn'}\">${c.ok?'OK':'CHECK'}</span></div>`).join('') : '<div class="muted small">?? ???? ????.</div>';
    const badge = $("repConsistency");
    if(badge){ badge.textContent = r.consistency?.ok ? '???????: ????' : '???????: ????'; badge.className = 'badge ' + (r.consistency?.ok ? 'ok':'warn'); }

    renderAging(r);
    renderCustomerStatements(r);
    if(!r.limited){ renderIncomeStatement(r); renderBalanceSheet(r); renderTrialBalance(r); }

    setMsg('repMsg', 'تم تحديث التقارير محلياً ('+esc(r.range?.from||'')+' → '+esc(r.range?.to||'')+'). مصدر البيانات: المبيعات/المخزون/المحاسبة/CRM/HR المحلية.', true);
  } catch(e){
    setMsg('repMsg', e.message || 'تعذر تحميل التقارير', false);
  }
}

function renderAging(r){
  const aging = r.receivables?.buckets || r.charts?.ar_aging || [];
  const el = $("repAging");
  if(!el) return;
  const total = (r.receivables?.total_due ?? r.kpis?.receivables_due ?? 0);
  const head = '<div class="item"><div class="name">?????? ????? ????????</div><div class="meta"><b>'+fmtMoney(total)+'</b> '+esc(r.currency_code||'')+'</div></div>';
  const rows = aging.map(b=>'<div class="item"><div class="name">'+esc(b.key||b.label)+'</div><div class="meta">'+fmtMoney(b.value||b.amount||0)+' ('+esc(b.count||0)+' ??????)</div></div>').join('');
  const note = '<div class="muted small" style="margin-top:8px">??????: ????? ??? ????????? ??????? ???? ???????? ??????? (payments/payload). ???????? ??? ??????? ??????? ???? ???.</div>';
  el.innerHTML = head + (rows || '<div class="muted small">?? ???? ??? ??? ??????.</div>') + note;
}

function renderCustomerStatements(r){
  const rows = r.tables?.customer_statements || r.receivables?.statements || [];
  const el = $("repCustomerStatements");
  if(!el) return;
  el.innerHTML = rows.length ? rows.slice(0,50).map(x=>'<div class="item"><div><div class="name">'+esc(x.customer_name||'-')+'</div><div class="meta">??????: '+esc(x.invoices||0)+' ? ??? ???: '+esc(x.last_day||'-')+'</div></div><div class="meta">?????? '+fmtMoney(x.gross)+' ? ????? '+fmtMoney(x.paid)+' ? ????? <b>'+fmtMoney(x.due)+'</b></div></div>').join('') : '<div class="muted small">?? ???? ?????? ?????/??? ??? ??????.</div>';
}

function renderIncomeStatement(r){
  const stmt = r.accounting?.income_statement || { rows:[], total_revenue:0, total_expenses:0, net_income:0 };
  const el = $("repIncomeStatement");
  if(!el) return;
  const rows = (stmt.rows||[]).filter(x=>Math.abs(Number(x.amount||0))>0.0001);
  const head = `<div class="item"><div class="name">صافي الدخل</div><div class="meta"><b>${fmtMoney(stmt.net_income)}</b> ${esc(r.currency_code||'')}</div></div>`
    + `<div class="item"><div class="name">إجمالي الإيرادات / المصروفات</div><div class="meta">${fmtMoney(stmt.total_revenue)} / ${fmtMoney(stmt.total_expenses)}</div></div>`;
  const closed = r.accounting?.closed_period;
  const period = closed ? `<div class="item"><div class="name">فترة مقفلة تغطي النطاق</div><div class="meta">${esc(closed.name||'')} (${esc(closed.start_date||'')} → ${esc(closed.end_date||'')})</div></div>` : '';
  el.innerHTML = head + period + (rows.length ? rows.map(x=>`<div class="item"><div><div class="name">${esc(x.code||'')} — ${esc(x.name||'')}</div><div class="meta">${x.type==='revenue'?'إيراد':'مصروف'}</div></div><div class="meta">${fmtMoney(x.amount)}</div></div>`).join('') : '<div class="muted small">لا توجد قيود إيراد/مصروف ضمن الفترة (قد تكون البيانات ما زالت مصروفات فقط).</div>');
}

function renderBalanceSheet(r){
  const b = r.accounting?.balance_sheet || {};
  const el = $("repBalanceSheet");
  if(!el) return;
  el.innerHTML = `<div class="item"><div class="name">الأصول</div><div class="meta">${fmtMoney(b.assets)}</div></div>`
    + `<div class="item"><div class="name">الخصوم</div><div class="meta">${fmtMoney(b.liabilities)}</div></div>`
    + `<div class="item"><div class="name">حقوق الملكية</div><div class="meta">${fmtMoney(b.equity)}</div></div>`
    + `<div class="item"><div class="name">صافي الدخل الجاري (ضمن حقوق الملكية)</div><div class="meta">${fmtMoney(b.net_income_from_accounts)}</div></div>`
    + `<div class="item"><div class="name">الخصوم + حقوق الملكية</div><div class="meta"><b>${fmtMoney(b.liabilities_and_equity)}</b></div></div>`
    + `<div class="item"><div class="name">الحالة</div><div class="meta">${b.balanced ? 'متوازنة ✓' : 'غير متوازنة'}</div></div>`;
}

function renderTrialBalance(r){
  const tb = r.accounting?.trial_balance || { rows:[], total_debit:0, total_credit:0, balanced:true };
  const summary = $("repTrialSummary");
  if(summary){ summary.textContent = 'ميزان المراجعة: ' + (tb.balanced ? 'متوازن ✓' : 'غير متوازن'); summary.className = 'badge ' + (tb.balanced ? 'ok':'warn'); }
  const el = $("repTrialBalance");
  if(el){
    el.innerHTML = (tb.rows||[]).length ? tb.rows.map(x=>`<div class="item"><div><div class="name">${esc(x.code||'')} — ${esc(x.name||'')}</div><div class="meta">افتتاحي ${fmtMoney(x.opening_balance)} • سندات ${fmtMoney(x.voucher_delta)}</div></div><div class="meta">مدين ${fmtMoney(x.period_debit)} / دائن ${fmtMoney(x.period_credit)} → ${fmtMoney(x.closing_balance)}</div></div>`).join('')
      + `<div class="item"><div class="name">الإجمالي</div><div class="meta">مدين ${fmtMoney(tb.total_debit)} / دائن ${fmtMoney(tb.total_credit)}</div></div>`
      : '<div class="muted small">لا توجد حسابات بعد. أضف حسابات من شجرة الحسابات.</div>';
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
    const entries = r.entries||[];
    el.innerHTML = `<div class="item"><div class="name">كشف ${esc(r.account?.code||'')} — ${esc(r.account?.name||'')}</div><div class="meta">افتتاحي ${fmtMoney(r.opening_balance)} → ختامي ${fmtMoney(r.closing_balance)}</div></div>`
      + (entries.length ? entries.map(e=>`<div class="item"><div><div class="name">${esc(e.no||e.kind||'')} — ${esc(e.description||'')}</div><div class="meta">${esc(e.day||'')} • ${e.kind==='voucher'?'سند':'قيد'}</div></div><div class="meta">مدين ${fmtMoney(e.debit)} / دائن ${fmtMoney(e.credit)} → ${fmtMoney(e.balance)}</div></div>`).join('')
        : '<div class="muted small">لا توجد حركات ضمن الفترة.</div>');
  }catch(e){ el.innerHTML = '<div class="msg err">'+esc(e.message||'تعذر تحميل الكشف')+'</div>'; }
}

function printReports(){
  const r = window.__lastReport;
  if(!r) return setMsg('repMsg','حمّل التقارير أولاً.', false);
  const w = window.open('', '_blank');
  if(!w) return;
  const rows = (arr, cols) => '<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>'+cols.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+arr.map(x=>'<tr>'+cols.map(c=>'<td>'+esc(x[c] ?? x[c.toLowerCase()] ?? '')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const top = (r.charts?.top_products||[]).map(x=>({name:x.name||x.key, qty:x.qty, total:fmtMoney(x.total)}));
  const recent = (r.tables?.recent_sales||[]).map(x=>({day:x.day, invoice:x.local_invoice_no, total:fmtMoney(x.total), currency:x.currency_code}));
  const k = r.kpis||{};
  w.document.write('<html dir="rtl"><head><meta charset="utf-8"><title>تقرير Tadber</title></head><body style="font-family:Tahoma,Arial;padding:20px">');
  w.document.write('<h2>تقرير تدبير</h2><div>الفترة: '+esc(r.range?.from||'')+' → '+esc(r.range?.to||'')+' | العملة: '+esc(r.currency_code||'')+'</div>');
  w.document.write('<h3>المؤشرات</h3><ul>');
  [['إجمالي المبيعات',fmtMoney(k.gross_sales)],['عدد الفواتير',k.sales_count],['متوسط الفاتورة',fmtMoney(k.avg_ticket)],['الربح الإجمالي',fmtMoney(k.gross_profit)],['قيمة المخزون',fmtMoney(k.stock_value_sell)],['نواقص المخزون',k.low_stock_count]].forEach(([a,b])=>w.document.write('<li>'+esc(a)+': '+esc(b)+'</li>'));
  w.document.write('</ul>');
  w.document.write('<h3>أفضل المنتجات</h3>'+rows(top,['name','qty','total']));
  w.document.write('<h3>أحدث المبيعات</h3>'+rows(recent,['day','invoice','total','currency']));
  const inc = (r.tables?.income_statement||[]).filter(x=>Math.abs(Number(x.amount||0))>0.0001).map(x=>({code:x.code,name:x.name,type:x.type==='revenue'?'إيراد':'مصروف',amount:fmtMoney(x.amount)}));
  if(inc.length || r.accounting?.income_statement){
    w.document.write('<h3>قائمة الدخل</h3>');
    w.document.write('<ul><li>إجمالي الإيرادات: '+fmtMoney(r.accounting?.income_statement?.total_revenue)+'</li><li>إجمالي المصروفات: '+fmtMoney(r.accounting?.income_statement?.total_expenses)+'</li><li>صافي الدخل: '+fmtMoney(r.accounting?.income_statement?.net_income)+'</li></ul>');
    if(inc.length) w.document.write(rows(inc,['code','name','type','amount']));
  }
  const tb = (r.tables?.trial_balance||[]).map(x=>({code:x.code, name:x.name, opening:fmtMoney(x.opening_balance), debit:fmtMoney(x.period_debit), credit:fmtMoney(x.period_credit), closing:fmtMoney(x.closing_balance)}));
  if(tb.length){
    w.document.write('<h3>ميزان المراجعة</h3>'+rows(tb,['code','name','opening','debit','credit','closing']));
    w.document.write('<div>الإجمالي: مدين '+fmtMoney(r.accounting?.trial_balance?.total_debit)+' / دائن '+fmtMoney(r.accounting?.trial_balance?.total_credit)+'</div>');
  }
  w.document.write('<p style="color:#666;font-size:12px">مصدر البيانات: قاعدة Tadber المحلية (SQLite). الفواتير القديمة تحتفظ بلقطة السعر وقت البيع.</p>');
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
  }catch(e){ setMsg('storeMsg', e.message||'تعذر تحميل طلبات الويب', false); }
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
      setMsg('storeMsg', (r.duplicate?'الطلب محوّل مسبقاً.':'تم تحويل الطلب إلى فاتورة محلية.')+' sale='+ (r.local_sale_id||''), true);
      renderWebOrders(r.items||[]);
      await refreshSync().catch(()=>{});
    }catch(e){ setMsg('storeMsg', e.message||'فشل تحويل الطلب', false); b.disabled=false; }
  });
}
async function publishStoreSnapshot(){
  const btn=$('btnPublishStore'); if(btn) btn.disabled=true;
  setMsg('storeMsg','جارٍ نشر الكتالوج/التقارير للويب...', true);
  try{
    const r = await api('/api/store/publish-snapshot', {method:'POST', body:'{}'});
    setMsg('storeMsg','تم النشر ✓ منتجات: '+(r.published||0)+' | عملة: '+(r.currency_code||''), true);
  }catch(e){ setMsg('storeMsg', e.message||'فشل النشر (تحقق من إعداد السحابة/الجلسة)', false); }
  finally{ if(btn) btn.disabled=false; }
}
async function pullWebOrders(){
  const btn=$('btnPullWebOrders'); if(btn) btn.disabled=true;
  setMsg('storeMsg','جارٍ سحب طلبات الويب...', true);
  try{
    const r = await api('/api/store/pull-orders', {method:'POST', body:'{}'});
    renderWebOrders(r.items||[]);
    setMsg('storeMsg','تم السحب ✓ جديد: '+(r.imported||0)+' / تم فحص: '+(r.checked||0), true);
  }catch(e){ setMsg('storeMsg', e.message||'فشل سحب الطلبات', false); }
  finally{ if(btn) btn.disabled=false; }
}
async function initModules() {
  $("btnToggleNav").onclick = () => $("sidebar").classList.toggle("open");
  $("modFilter").addEventListener("input", renderModuleTable);
  if ($("btnLoadReports")) $("btnLoadReports").onclick = () => loadReports();
  if ($("btnPrintReports")) $("btnPrintReports").onclick = () => printReports();
  if ($("btnLoadLedger")) $("btnLoadLedger").onclick = () => loadAccountLedger();
  if ($("btnPublishStore")) $("btnPublishStore").onclick = () => publishStoreSnapshot();
  if ($("btnPullWebOrders")) $("btnPullWebOrders").onclick = () => pullWebOrders();
  // default report range: current month
  const today = new Date().toISOString().slice(0,10);
  if ($("repFrom") && !$("repFrom").value) $("repFrom").value = today.slice(0,8) + '01';
  if ($("repTo") && !$("repTo").value) $("repTo").value = today;
  window.addEventListener("hashchange", () => navigateFromHash().catch(() => {}));
  await loadModuleMeta();
  await navigateFromHash();
}

window.TadberModules = {
  init: initModules,
  refreshSummary: async () => { if (moduleMeta) await loadModuleMeta(); },
  refresh: async () => { await loadModuleMeta(); if (activeModuleId) await loadModuleRows(); else renderDashboard(); },
};
