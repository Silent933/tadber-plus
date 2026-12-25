const $ = (id) => document.getElementById(id);
let store = { licenses: [], commands: [] };

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function msg(id, text, ok) { const el = $(id); if (!el) return; el.textContent = text || ""; el.className = "msg " + (ok == null ? "" : ok ? "ok" : "err"); }
function toast(text) {
  const el = $("toast"); el.textContent = text; el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 2200);
}
async function copy(text, label = "تم النسخ ✅") {
  try { await navigator.clipboard.writeText(text); toast(label); }
  catch {
    const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta);
    ta.select(); document.execCommand("copy"); ta.remove(); toast(label);
  }
}
function whatsappMessage(kind, token, lic) {
  const head = kind === "key" ? "مفتاح تنشيط تَدبير POS" : "أمر تحديث/إلغاء لترخيص تَدبير POS";
  return `${head}${lic?.name ? ` — ${lic.name}` : ""}\n\nانسخ النص التالي بالكامل والصقه في التطبيق:\n\n${token}\n\nخطوات الاستيراد: الإعدادات ← الترخيص ← استيراد أمر/مفتاح (أو معالج أول تشغيل للمفتاح الأول).\nلأي استفسار تواصل مع مالك النظام.`;
}

async function loadState() {
  const s = await api("/api/state");
  $("keyBadge").textContent = s.privateKeyReady ? "المفتاح الخاص جاهز ✅" : "يحتاج تهيئة";
  $("keyBadge").className = "badge" + (s.privateKeyReady ? "" : " off");
  $("fpBadge").textContent = s.keyFingerprint ? `بصمة المفتاح العام: ${s.keyFingerprint}` : "";
  $("initPath").textContent = s.privateKeyFile;
  $("backupPath").textContent = s.licensesFile;
  if (!s.privateKeyReady) {
    $("initBox").hidden = false;
    $("main").hidden = true;
  } else {
    $("initBox").hidden = true;
    $("main").hidden = false;
    store = s.store;
    render();
  }
}

function render() {
  $("licCount").textContent = store.licenses.length;
  $("licenses").innerHTML = store.licenses.slice().reverse().map((l) => {
    const features = Object.entries(l.features || {}).filter(([, v]) => v).map(([k]) => k).join(", ") || "—";
    const exp = l.expires || "بدون انتهاء";
    return `<div class="lic" data-kid="${esc(l.kid)}">
      <div class="lic-top">
        <div><div class="lic-name">${esc(l.name || "بدون اسم")} <span class="status ${l.status === "revoked" ? "revoked" : ""}">${l.status === "revoked" ? "مُلغى" : "نشط"}</span></div>
        <div class="meta">المستأجر: <span class="code">${esc(l.tid)}</span> • الباقة: ${esc(l.plan)} • الحسابات: ${esc(l.max_users)} • الأجهزة: ${esc(l.max_devices)} • الانتهاء: ${esc(exp)}<br/>
        الميزات: ${esc(features)} • بصمة المفتاح: <span class="code">${esc(l.fingerprint || "")}</span>${l.note ? ` • ${esc(l.note)}` : ""}</div></div>
      </div>
      <div class="actions">
        <button class="ghost tiny" data-act="copy-key" data-kid="${esc(l.kid)}">نسخ المفتاح</button>
        <button class="ghost tiny" data-act="whats-key" data-kid="${esc(l.kid)}">رسالة واتساب للمفتاح</button>
        <button class="ghost tiny" data-act="update" data-kid="${esc(l.kid)}">تعديل / تحديث</button>
        ${l.status === "revoked"
          ? `<button class="ghost tiny" data-act="restore" data-kid="${esc(l.kid)}">استعادة التنشيط</button>`
          : `<button class="danger tiny" data-act="revoke" data-kid="${esc(l.kid)}">إلغاء تنشيط</button>`}
      </div>
    </div>`;
  }).join("") || '<div class="muted small">لا توجد مفاتيح بعد. أنشئ أول مفتاح من النموذج أعلاه.</div>';

  $("commands").innerHTML = store.commands.slice().reverse().map((c) => `
    <div class="lic">
      <div class="lic-top">
        <div><div class="lic-name">${c.cmd === "revoke" ? "إلغاء تنشيط" : c.cmd === "restore" ? "استعادة تنشيط" : "تحديث ترخيص"} — <span class="code">${esc(c.kid.slice(0, 8))}</span></div>
        <div class="meta">${esc(c.created_at || c.iat)} ${c.reason ? `• ${esc(c.reason)}` : ""} • بصمة الأمر: <span class="code">${esc(c.fingerprint || "")}</span>
        ${c.changes && Object.keys(c.changes).length ? `<br/>التغييرات: <span class="code">${esc(JSON.stringify(c.changes))}</span>` : ""}</div></div>
      </div>
      <div class="actions">
        <button class="ghost tiny" data-act="copy-cmd" data-id="${esc(c.id)}">نسخ الأمر</button>
        <button class="ghost tiny" data-act="whats-cmd" data-id="${esc(c.id)}">رسالة واتساب للأمر</button>
      </div>
    </div>`).join("") || '<div class="muted small">لم تُصدر أي أوامر بعد.</div>';

  $("licenses").querySelectorAll("[data-act]").forEach((b) => b.onclick = () => handleLicAction(b.getAttribute("data-act"), b.getAttribute("data-kid")));
  $("commands").querySelectorAll("[data-act]").forEach((b) => b.onclick = () => handleCmdAction(b.getAttribute("data-act"), b.getAttribute("data-id")));
}

function findLic(kid) { return store.licenses.find((x) => x.kid === kid); }
function findCmd(id) { return store.commands.find((x) => x.id === id); }

function handleLicAction(act, kid) {
  const l = findLic(kid);
  if (!l) return;
  if (act === "copy-key") return copy(l.key);
  if (act === "whats-key") return copy(whatsappMessage("key", l.key, l));
  if (act === "update") return openCommandModal(l, "update");
  if (act === "revoke") return openCommandModal(l, "revoke");
  if (act === "restore") return openCommandModal(l, "restore");
}
function handleCmdAction(act, id) {
  const c = findCmd(id);
  if (!c) return;
  if (act === "copy-cmd") return copy(c.token);
  if (act === "whats-cmd") return copy(whatsappMessage("cmd", c.token, findLic(c.kid)));
}

function openModal(title, html) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = html;
  $("modal").hidden = false;
}
function closeModal() { const m = $("modal"); m.hidden = true; m.style.display = "none"; }

function openCommandModal(lic, cmd) {
  const isUpdate = cmd === "update";
  openModal(`${cmd === "revoke" ? "إلغاء تنشيط" : cmd === "restore" ? "استعادة تنشيط" : "تحديث الترخيص"} — ${lic.name || ""}`, `
    <div class="muted small">يُولّد أمرًا موقّعًا من المفتاح الخاص. أرسله للعميل لاستيراده من «الإعدادات ← الترخيص»، أو انشر ملف السياسة السحابية للتطبيق التلقائي عند الاتصال.</div>
    ${isUpdate ? `<div class="row">
      <label>الباقة<input id="cPlan" value="${esc(lic.plan)}" /></label>
      <label>أقصى حسابات<input id="cUsers" type="number" min="1" max="10000" value="${esc(lic.max_users)}" /></label>
      <label>أقصى أجهزة<input id="cDevices" type="number" min="1" max="1000" value="${esc(lic.max_devices)}" /></label>
      <label>تاريخ الانتهاء<input id="cExpires" type="date" value="${esc(lic.expires || "")}" /></label>
    </div>
    <div class="row">
      <label class="inline"><input type="checkbox" class="cFeature" value="cloud_sync" ${lic.features?.cloud_sync ? "checked" : ""} /> مزامنة سحابية</label>
      <label class="inline"><input type="checkbox" class="cFeature" value="reports" ${lic.features?.reports ? "checked" : ""} /> تقارير</label>
      <label class="inline"><input type="checkbox" class="cFeature" value="hr" ${lic.features?.hr ? "checked" : ""} /> موظفين/HR</label>
      <label class="inline"><input type="checkbox" class="cFeature" value="crm" ${lic.features?.crm ? "checked" : ""} /> CRM</label>
    </div>` : ""}
    <div class="row"><label>السبب / ملاحظة (تظهر للعميل)<input id="cReason" placeholder="مثال: تمديد الاشتراك / إيقاف آجل" /></label></div>
    <div class="row"><button id="cSubmit" class="${cmd === "revoke" ? "danger" : "primary"}">توليد الأمر الموقّع</button></div>
    <div id="cResult" hidden>
      <h3>الأمر جاهز للإرسال</h3>
      <textarea id="cToken" rows="4" readonly></textarea>
      <div class="row">
        <button id="cCopy" class="primary">نسخ الأمر</button>
        <button id="cWhats" class="ghost">نسخ رسالة واتساب جاهزة</button>
        <button id="cPolicy" class="ghost">تنزيل ملف السياسة السحابية المحدّث</button>
      </div>
    </div>
    <div id="cMsg" class="msg"></div>`);

  $("cSubmit").onclick = async () => {
    try {
      const body = { cmd, reason: $("cReason").value.trim() };
      if (isUpdate) {
        body.plan = $("cPlan").value.trim();
        body.max_users = $("cUsers").value;
        body.max_devices = $("cDevices").value;
        body.expires = $("cExpires").value || null;
        body.features = Object.fromEntries([...document.querySelectorAll(".cFeature")].map((x) => [x.value, x.checked]));
      }
      const r = await api(`/api/licenses/${encodeURIComponent(lic.kid)}/command`, { method: "POST", body });
      $("cResult").hidden = false;
      $("cToken").value = r.command.token;
      $("cCopy").onclick = () => copy(r.command.token);
      $("cWhats").onclick = () => copy(whatsappMessage("cmd", r.command.token, lic));
      $("cPolicy").onclick = () => { window.location.href = "/api/export-policy"; };
      toast("تم توليد الأمر الموقّع ✅");
      await loadState();
    } catch (e) { msg("cMsg", e.message, false); }
  };
  $("modalClose").onclick = closeModal;
}

// Wiring
$("btnGenUuid").onclick = async () => {
  const id = crypto.randomUUID ? crypto.randomUUID() : "10000000-0000-4000-8000-" + String(Date.now()).padStart(12, "0");
  $("fTenant").value = id;
};
$("btnCreate").onclick = async () => {
  try {
    const r = await api("/api/licenses", { method: "POST", body: {
      name: $("fName").value.trim(), tenant: $("fTenant").value.trim() || undefined,
      plan: $("fPlan").value.trim(), max_users: $("fUsers").value, max_devices: $("fDevices").value,
      expires: $("fExpires").value || null, note: $("fNote").value.trim(),
      features: Object.fromEntries([...document.querySelectorAll(".fFeature")].map((x) => [x.value, x.checked])),
    } });
    $("fName").value = ""; $("fTenant").value = ""; $("fNote").value = "";
    msg("createMsg", "تم إصدار المفتاح ✅ انسخه من بطاقة المفتاح وأرسله للعميل.", true);
    openModal(`مفتاح التنشيط — ${r.license.name || "جديد"}`, `
      <div class="muted small">الصق هذا المفتاح في معالج أول تشغيل على جهاز العميل. يبدأ بـ <span class="code">TDBR1.</span></div>
      <textarea id="newKey" rows="4" readonly>${esc(r.license.key)}</textarea>
      <div class="row"><button id="newCopy" class="primary">نسخ المفتاح</button><button id="newWhats" class="ghost">نسخ رسالة واتساب جاهزة</button></div>`);
    $("newCopy").onclick = () => copy(r.license.key);
    $("newWhats").onclick = () => copy(whatsappMessage("key", r.license.key, r.license));
    $("modalClose").onclick = closeModal;
    await loadState();
  } catch (e) { msg("createMsg", e.message, false); }
};
$("btnInit").onclick = async () => {
  try { await api("/api/init", { method: "POST" }); toast("تم إنشاء المفاتيح ✅"); await loadState(); }
  catch (e) { toast(e.message); }
};
$("btnPolicy").onclick = () => { window.location.href = "/api/export-policy"; };
$("btnBackup").onclick = () => { window.location.href = "/api/backup"; };
$("restoreFile").onchange = async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const r = await api("/api/restore", { method: "POST", body: data });
    msg("backupMsg", `تمت الاستعادة: ${r.licenses} مفتاح ✅`, true);
    await loadState();
  } catch (err) { msg("backupMsg", err.message, false); }
};
document.querySelectorAll(".tab").forEach((t) => t.onclick = () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
  t.classList.add("active");
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== "view-" + t.getAttribute("data-view"); });
});
$("modalClose").onclick = closeModal;
$("modal").addEventListener("click", (e) => { if (e.target === $("modal")) closeModal(); });

loadState().catch((e) => toast(e.message));
