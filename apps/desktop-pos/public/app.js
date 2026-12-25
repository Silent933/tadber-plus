const $ = (id) => document.getElementById(id);
let cart = [];
let lastReceipt = null;

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
function money(n) { return Number(n || 0).toFixed(2); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c])); }
function setMsg(id, text, ok) { const el = $(id); if (!el) return; el.textContent = text || ""; el.className = "msg " + (ok == null ? "" : ok ? "ok" : "err"); }

async function refreshSession() {
  try {
    const s = await api("/api/session");
    $("statusLine").textContent = s.signedIn ? `مسجل الدخول: ${s.email || ""} | tenant: ${s.tenant_id || "غير معروف"} | محلي 100%` : "غير مسجل (يمكن البيع محليًا، لكن المزامنة تحتاج تسجيل دخول).";
    $("btnLogout").style.display = s.signedIn ? "inline-block" : "none";
  } catch (e) { $("statusLine").textContent = "تعذر قراءة الجلسة المحلية."; }
}
async function refreshSettings() {
  const s = await api("/api/settings");
  $("warehouseId").value = s.warehouse_id || "";
  $("branchId").value = s.branch_id || "";
  $("terminalId").value = s.terminal_id || "";
  $("currency").value = s.currency_code || "USD";
  $("cur").textContent = $("currency").value || "USD";
}
async function refreshSync() {
  try {
    const s = await api("/api/sync/status");
    $("syncBadge").textContent = navigator.onLine ? `معلّق: ${s.pending} | تعارض: ${s.conflicts}` : `أوفلاين | معلّق: ${s.pending}`;
    $("syncBadge").style.background = s.pending > 0 ? "#fff8e6" : "#eef7f1";
    $("syncInfo").textContent = `آخر سحب: ${s.lastPull || "—"} | آخر مزامنة: ${s.lastSync || "—"} | أخطاء: ${s.errors} | معلّق: ${s.pending} | تعارضات: ${s.conflicts}`;
    $("shiftInfo").textContent = s.activeShiftId ? `وردية مفتوحة: ${String(s.activeShiftId).slice(0,8)}` : "لا توجد وردية مفتوحة محليًا.";
    const out = await api("/api/sync/outbox");
    $("outbox").innerHTML = (out.items || []).slice(0, 20).map((e) => `<div class="item"><div><div class="name">${esc(e.event_type)}</div><div class="meta">${esc(String(e.id).slice(0,8))} — ${esc(e.created_at)}</div></div><div class="meta">${esc(e.status)}${e.last_error?` — ${esc(e.last_error)}`:""}</div></div>`).join("") || '<div class="muted small">لا توجد أحداث.</div>';
    const conf = await api("/api/conflicts");
    $("conflicts").innerHTML = (conf.items || []).slice(0, 30).map((c) => `<div class="item"><div><div class="name">${esc(c.kind)}</div><div class="meta">${esc(c.message)} ${c.ref_id?`(${esc(String(c.ref_id).slice(0,8))})`:""}</div></div><div>${c.resolved_at?'<span class="meta">تمت المعالجة</span>':`<button class="ghost" data-resolve="${esc(c.id)}">تجاوز</button>`}</div></div>`).join("") || '<div class="muted small">لا توجد تعارضات.</div>';
    $("conflicts").querySelectorAll("[data-resolve]").forEach((b)=>b.addEventListener("click", async ()=>{ await api("/api/conflicts/resolve",{method:"POST",body:{id:b.getAttribute("data-resolve"), note:"resolved from UI"}}); await refreshSync(); }));
  } catch (e) { $("syncInfo").textContent = e.message; }
}

function renderCatalog(items) {
  $("catalog").innerHTML = (items || []).map((v) => `<div class="item">
    <div><div class="name">${esc(v.name || v.sku || v.id)}</div><div class="meta">${esc(v.sku||"")} ${v.barcode?`| ${esc(v.barcode)}`:""} | ${esc(v.currency_code||"")} ${money(v.price)}</div></div>
    <button class="ghost" data-add="${esc(v.id)}">إضافة</button>
  </div>`).join("") || '<div class="muted small">لا نتائج. اسحب الكتالوج بعد تسجيل الدخول.</div>';
  $("catalog").querySelectorAll("[data-add]").forEach((btn) => btn.addEventListener("click", () => {
    const v = items.find((x) => x.id === btn.getAttribute("data-add")); if (v) addToCart(v);
  }));
}
function addToCart(v) {
  const ex = cart.find((l) => l.variant_id === v.id);
  if (ex) ex.qty += 1; else cart.push({ variant_id: v.id, name: v.name || v.sku || v.id, sku: v.sku, qty: 1, unit_price: Number(v.price || 0), discount_amount: 0, tax_amount: 0 });
  renderCart();
}
function renderCart() {
  $("cart").innerHTML = cart.map((l, i) => `<div class="item">
    <div><div class="name">${esc(l.name)}</div><div class="meta">${esc(l.sku||"")} | ${money(l.unit_price)}</div></div>
    <div style="display:flex;gap:6px;align-items:center">
      <input class="qty" type="number" min="1" step="1" value="${l.qty}" data-qty="${i}" />
      <div class="meta">${money(l.qty*l.unit_price)}</div>
      <button class="ghost" data-rm="${i}">حذف</button>
    </div>
  </div>`).join("") || '<div class="muted small">السلة فارغة.</div>';
  $("cart").querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => { cart.splice(Number(b.getAttribute("data-rm")),1); renderCart(); }));
  $("cart").querySelectorAll("[data-qty]").forEach((inp) => inp.addEventListener("change", () => { const i=Number(inp.getAttribute("data-qty")); cart[i].qty = Math.max(1, Number(inp.value||1)); renderCart(); }));
  const total = cart.reduce((s,l)=>s + l.qty*l.unit_price - Number(l.discount_amount||0) + Number(l.tax_amount||0), 0);
  $("total").textContent = money(total);
  $("payAmount").value = money(total);
  $("cur").textContent = $("currency").value || "USD";
}

async function doSearch() {
  const q = $("search").value.trim();
  const r = await api("/api/catalog/search?q=" + encodeURIComponent(q));
  renderCatalog(r.items || []);
}

async function saveSettings() {
  await api("/api/settings", { method:"POST", body:{ warehouse_id:$("warehouseId").value.trim(), branch_id:$("branchId").value.trim(), terminal_id:$("terminalId").value.trim(), currency_code:$("currency").value.trim() || "USD" } });
  $("cur").textContent = $("currency").value.trim() || "USD";
  setMsg("settingsMsg", "تم حفظ إعدادات الجهاز محليًا.", true);
}

async function pullData() {
  setMsg("settingsMsg", "جارٍ السحب...", null);
  try {
    await saveSettings();
    const body = { warehouse_id: $("warehouseId").value.trim() };
    const r = await api("/api/sync/run", { method:"POST", body });
    setMsg("settingsMsg", `تم. الكتالوج: ${JSON.stringify(r.catalog)} | المخزون: ${JSON.stringify(r.stock)} | الدفع: ${JSON.stringify(r.pushed)}`, true);
    await doSearch(); await refreshSync();
  } catch (e) { setMsg("settingsMsg", e.message, false); }
}

async function saveSale() {
  if (!cart.length) return setMsg("saleMsg","السلة فارغة.", false);
  const warehouseId = $("warehouseId").value.trim();
  const branchId = $("branchId").value.trim();
  if (!warehouseId || !branchId) return setMsg("saleMsg", "أدخل warehouse_id و branch_id أولًا.", false);
  const total = cart.reduce((s,l)=>s + l.qty*l.unit_price, 0);
  const payload = {
    branch_id: branchId,
    warehouse_id: warehouseId,
    currency_code: $("currency").value.trim() || "USD",
    exchange_rate: 1,
    note: $("note").value.trim() || null,
    allow_negative: false,
    local_invoice_no: `LOCAL-${Date.now()}`,
    lines: cart.map((l) => ({ variant_id: l.variant_id, qty: l.qty, unit_price: l.unit_price, discount_amount: l.discount_amount, tax_amount: l.tax_amount })),
    payments: [{ method_name: $("payMethod").value.trim() || "cash", amount: Number($("payAmount").value || total), currency_code: $("currency").value.trim() || "USD" }],
  };
  try {
    const r = await api("/api/sales", { method:"POST", body: payload });
    lastReceipt = { ...payload, id: r.id, total };
    setMsg("saleMsg", `تم الحفظ محليًا. رقم محلي: ${r.id.slice(0,8)} — سيُزامن عند الاتصال.`, true);
    cart = []; $("note").value = ""; renderCart(); await refreshSync();
  } catch (e) { setMsg("saleMsg", e.message, false); }
}

function printReceipt() {
  if (!lastReceipt) return setMsg("saleMsg", "لا يوجد إيصال محفوظ بعد.", false);
  const w = window.open("", "_blank", "width=420,height=700");
  const rows = lastReceipt.lines.map((l)=>`<tr><td>${esc(l.variant_id.slice(0,8))}</td><td>${l.qty}</td><td>${money(l.unit_price)}</td><td>${money(l.qty*l.unit_price)}</td></tr>`).join("");
  w.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>إيصال</title>
  <style>body{font-family:Tahoma,Arial,sans-serif;padding:16px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ddd;padding:6px;font-size:12px;text-align:right}</style></head>
  <body><h3>تدبير — إيصال بيع (محلي)</h3><div>رقم: ${esc(lastReceipt.id)}</div><div>${new Date().toLocaleString("en-GB")}</div>
  <table><thead><tr><th>الصنف</th><th>كمية</th><th>سعر</th><th>إجمالي</th></tr></thead><tbody>${rows}</tbody></table>
  <p><strong>الإجمالي: ${money(lastReceipt.total)} ${esc(lastReceipt.currency_code||"")}</strong></p>
  <script>window.print();<\/script></body></html>`);
  w.document.close();
}

async function openDrawer() {
  const nav = navigator;
  if (!nav.serial?.requestPort) { setMsg("saleMsg", "المتصفح/البيئة لا تدعم Web Serial. وصّل درج النقد عبر الطابعة/جسر محلي.", false); return; }
  if (!window.confirm("فتح درج النقد الآن؟")) return;
  try {
    const b = new Uint8Array([27,112,0,25,250]);
    const port = await nav.serial.requestPort();
    await port.open({ baudRate: 9600 });
    const writer = port.writable?.getWriter();
    if (writer) { await writer.write(b); writer.releaseLock(); }
    await port.close();
    setMsg("saleMsg", "تم إرسال أمر فتح درج النقد.", true);
  } catch (e) { setMsg("saleMsg", "تعذر فتح الدرج: " + e.message, false); }
}

async function login() {
  try {
    setMsg("authMsg","جارٍ تسجيل الدخول...", null);
    const r = await api("/api/login", { method:"POST", body:{ email:$("email").value.trim(), password:$("password").value } });
    $("password").value = "";
    setMsg("authMsg", `تم الدخول: ${r.email || ""}`, true);
    await refreshSession();
  } catch (e) { setMsg("authMsg", e.message, false); }
}
async function logout() { await api("/api/logout",{method:"POST"}); await refreshSession(); setMsg("authMsg","تم الخروج.", true); }

async function openShift() {
  try {
    await saveSettings();
    const body = { branch_id: $("branchId").value.trim(), terminal_id: $("terminalId").value.trim() || null, opening_cash: Number($("openingCash").value || 0), note: "local open" };
    if (!body.branch_id || !body.terminal_id) return setMsg("settingsMsg", "أدخل branch_id و terminal_id لفتح وردية.", false);
    const r = await api("/api/shifts/open", { method:"POST", body });
    setMsg("settingsMsg", `تم فتح وردية محليًا (${String(r.id).slice(0,8)}). ستُزامن عند الاتصال.`, true);
    await refreshSync();
  } catch (e) { setMsg("settingsMsg", e.message, false); }
}
async function closeShift() {
  try {
    const body = { closing_cash: Number($("closingCash").value || 0), note: "local close" };
    const r = await api("/api/shifts/close", { method:"POST", body });
    setMsg("settingsMsg", `تم إقفال الوردية محليًا (${String(r.shift_id).slice(0,8)}). ستُزامن عند الاتصال.`, true);
    await refreshSync();
  } catch (e) { setMsg("settingsMsg", e.message, false); }
}

$("btnLogin").addEventListener("click", login);
$("btnLogout").addEventListener("click", logout);
$("btnSearch").addEventListener("click", () => doSearch().catch((e)=>setMsg("saleMsg",e.message,false)));
$("search").addEventListener("keydown", (e)=>{ if(e.key==="Enter") doSearch().catch((e2)=>setMsg("saleMsg",e2.message,false)); });
$("btnSaveSettings").addEventListener("click", () => saveSettings().catch((e)=>setMsg("settingsMsg",e.message,false)));
$("btnPull").addEventListener("click", pullData);
$("btnSave").addEventListener("click", saveSale);
$("btnPrint").addEventListener("click", printReceipt);
$("btnDrawer").addEventListener("click", openDrawer);
$("btnOpenShift").addEventListener("click", openShift);
$("btnCloseShift").addEventListener("click", closeShift);
$("btnSync").addEventListener("click", async ()=>{ setMsg("saleMsg","جارٍ المزامنة...",null); try{ const r=await api("/api/sync/run",{method:"POST", body:{warehouse_id:$("warehouseId").value.trim()}}); setMsg("saleMsg","تمت المزامنة: "+JSON.stringify(r.pushed), true); await refreshSync(); } catch(e){ setMsg("saleMsg","فشل المزامنة: "+e.message,false); await refreshSync(); } });
window.addEventListener("online", refreshSync); window.addEventListener("offline", refreshSync);

(async function init(){
  await refreshSession(); await refreshSettings(); await refreshSync();
  try { await doSearch(); } catch {}
})();
