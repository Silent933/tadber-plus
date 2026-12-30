const TOKEN_KEY = "tadber_local_token";
const $ = (id) => document.getElementById(id);
const token = () => localStorage.getItem(TOKEN_KEY) || "";
let cart = [];
let lastReceipt = null;
let currentState = null;
let currentUser = null;
let config = {};
let bizType = "cosmetics";
let extraRows = [];
let wizardOverride = null;
let saleIdem = null;

async function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json" };
  const t = token();
  if (t) headers["x-tadber-session"] = t;
  const res = await fetch(path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.includes("/auth/login")) {
    localStorage.removeItem(TOKEN_KEY);
    const st = await fetch("/api/setup/state").then((r) => r.json()).catch(() => ({ state: "ready" }));
    renderAuth(st?.state === "needs_manager" ? st : { state: "ready" });
    throw new Error("انتهت الجلسة، يرجى تسجيل الدخول");
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function uid() { return window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
function money(n) { return Number(n || 0).toFixed(2); }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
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
    [/fetch|network|ECONNREFUSED|Failed to fetch/i, "تعذّر الاتصال بالخادم المحلي. تأكد من تشغيل التطبيق ثم أعد المحاولة."],
    [/HTTP 5\d\d|internal server/i, "حدث خطأ داخل نظام التطبيق المحلي. راجع سجل العمليات أو أعد التشغيل."],
  ];
  for (const [re, text] of rules) if (re.test(msg)) return text;
  if (/^HTTP \d+$/.test(msg)) return fallback + " (رمز الاستجابة " + msg.replace("HTTP ", "") + ")";
  return msg.replace(/\b(Error|TypeError|SyntaxError):\s*/gi, "").trim() || fallback;
}
function fmtShortTime(v) {
  if (!v) return "—";
  const s = String(v);
  const m = s.match(/^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/);
  return m ? s.slice(0, 10) + " " + m[1] : s;
}
function setMsg(id, text, ok) { const el = $(id); if (!el) return; el.textContent = text || ""; el.className = "msg " + (ok == null ? "" : ok ? "ok" : "err"); }

const BUSINESS_TYPES = [
  ["cosmetics", "مستحضرات تجميل"], ["grocery", "بقالة / مواد غذائية"], ["clothing", "ملابس"],
  ["pharmacy", "صيدلية"], ["restaurant", "مطعم"], ["general", "نشاط عام"],
];
const DEFAULT_PAYMENTS = ["cash", "sham_cash", "card", "credit"];

// ---------------- Auth / Setup wizard ----------------
function stepDots(idx, total) {
  return Array.from({ length: total }, (_, i) => `<span class="dot ${i <= idx ? "on" : ""}"></span>`).join("");
}
function renderAuth(setup, msg = "", ok = null) {
  $("appShell").hidden = true;
  $("authShell").hidden = false;
  const serverState = setup?.state || "ready";
  const steps = ["needs_manager", "needs_activation", "needs_config", "needs_extra_users"];
  const serverIdx = steps.indexOf(serverState);
  let state = serverState;
  if (wizardOverride && serverState !== "ready") {
    const ovIdx = steps.indexOf(wizardOverride);
    if (ovIdx !== -1 && ovIdx <= serverIdx) state = wizardOverride;
    else wizardOverride = null;
  } else {
    wizardOverride = null;
  }
  currentState = serverState;
  const titles = {
    needs_manager: "الخطوة 1: إنشاء حساب المدير",
    needs_activation: "الخطوة 2: مفتاح التنشيط",
    needs_config: "الخطوة 3: تهيئة النشاط التجاري",
    needs_extra_users: "الخطوة 4: حسابات إضافية (اختياري)",
    ready: "تسجيل الدخول",
  };
  const descs = {
    needs_manager: "أنشئ حساب المدير الأول (بريد إلكتروني أو اسم مستخدم + كلمة مرور). سيظهر اسمك في سجل العمليات.",
    needs_activation: "أدخل مفتاح التنشيط الذي سلّمك إياه مالك النظام. يعمل التنشيط بدون إنترنت.",
    needs_config: "حدّد طريقة عمل المحل. يمكن تعديل كل هذه الخيارات لاحقًا من الإعدادات.",
    needs_extra_users: "يمكنك إنشاء حساب مدير ثانٍ أو حساب كاشير الآن، أو تخطّي هذه الخطوة وإضافتها من الإعدادات.",
    ready: "أدخل اسم المستخدم / الإيميل وكلمة المرور للدخول إلى التطبيق.",
  };
  const stepIdx = steps.indexOf(state);
  const stepNames = ["حساب المدير", "التنشيط", "إعدادات النشاط", "حسابات إضافية"];
  $("authStep").textContent = state === "ready" ? "تَدبير POS — تطبيق محلي"
    : state === "edit_manager" ? "تهيئة النظام • تعديل حساب المدير"
    : `تهيئة النظام • الخطوة ${stepIdx + 1} من 4: ${stepNames[stepIdx] || ""}`;
  $("authTitle").textContent = titles[state] || (state === "edit_manager" ? "تعديل بيانات حساب المدير" : "تَدبير");
  $("authDesc").textContent = descs[state] || (state === "edit_manager" ? "يمكنك تعديل الاسم الظاهر أو كلمة المرور لحساب المدير الحالي ثم العودة." : "");
  $("authFooter").innerHTML = (state === "ready" || state === "edit_manager") ? "" : stepDots(stepIdx, 4);
  setMsg("authMsg", msg, ok);

  if (state === "needs_manager") {
    $("authBody").innerHTML = `
      <div class="row">
        <label>الإيميل أو اسم المستخدم<input id="wmUser" autocomplete="username" /></label>
        <label>الاسم الظاهر في السجل<input id="wmName" placeholder="مثال: عبدالرحمن" /></label>
      </div>
      <div class="row">
        <label>كلمة المرور (6 أحرف فأكثر)<input id="wmPass" type="password" autocomplete="new-password" /></label>
        <label>تأكيد كلمة المرور<input id="wmPass2" type="password" autocomplete="new-password" /></label>
      </div>
      <button id="wmSubmit" class="primary">إنشاء حساب المدير والمتابعة</button>`;
    $("wmSubmit").onclick = async () => {
      try {
        if ($("wmPass").value !== $("wmPass2").value) throw new Error("كلمتا المرور غير متطابقتين");
        const r = await api("/api/setup/manager", { method: "POST", body: {
          username: $("wmUser").value.trim(), display_name: $("wmName").value.trim(), password: $("wmPass").value,
        } });
        localStorage.setItem(TOKEN_KEY, r.token);
        renderAuth(r.setup);
      } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
    };
  } else if (state === "edit_manager") {
    $("authBody").innerHTML = `<div class="muted small">جارٍ تحميل بيانات الحساب...</div>`;
    (async () => {
      try {
        const me = await api("/api/auth/me");
        const u = me.user || {};
        $("authBody").innerHTML = `
          <div class="row">
            <label>اسم المستخدم / الإيميل<input id="weUser" value="${esc(u.username || "")}" disabled /></label>
            <label>الاسم الظاهر في السجل<input id="weName" value="${esc(u.name || "")}" /></label>
          </div>
          <div class="row">
            <label>كلمة مرور جديدة (اختياري)<input id="wePass" type="password" autocomplete="new-password" placeholder="اتركه فارغًا للإبقاء على الحالية" /></label>
            <label>تأكيد كلمة المرور<input id="wePass2" type="password" autocomplete="new-password" /></label>
          </div>
          <div class="row" style="margin-top:10px">
            <button id="weBack" class="ghost" type="button">العودة للخطوة التالية</button>
            <button id="weSave" class="primary">حفظ التعديل</button>
          </div>`;
        $("weBack").onclick = () => { wizardOverride = null; renderAuth(setup); };
        $("weSave").onclick = async () => {
          try {
            if ($("wePass").value && $("wePass").value !== $("wePass2").value) throw new Error("كلمتا المرور غير متطابقتين");
            const body = { display_name: $("weName").value.trim() };
            if ($("wePass").value) body.password = $("wePass").value;
            await api("/api/users/" + encodeURIComponent(u.id), { method: "PATCH", body });
            wizardOverride = null;
            renderAuth(setup, "تم حفظ تعديل بيانات حساب المدير.", true);
          } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
        };
      } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
    })();
  } else if (state === "needs_activation") {
    $("authBody").innerHTML = `
      <label>مفتاح التنشيط
        <textarea id="waKey" rows="4" dir="ltr" spellcheck="false" placeholder="TDBR1...." style="font-family:Consolas,monospace;font-size:12px;direction:ltr;text-align:left"></textarea>
      </label>
      <div class="muted small">الصق المفتاح كما استلمته من مالك النظام. يبدأ بـ <code dir="ltr">TDBR1.</code> ويعمل بدون إنترنت. تجنّب إضافة مسافات أو أسطر إضافية.</div>
      <div class="row" style="margin-top:10px">
        <button id="waBack" class="ghost" type="button">رجوع لتعديل حساب المدير</button>
        <button id="waReset" class="ghost" type="button">نسيت بيانات المدير؟ إعادة تعيين</button>
        <button id="waSubmit" class="primary">تفعيل النظام</button>
      </div>`;
    $("waBack").onclick = () => { wizardOverride = "edit_manager"; renderAuth(setup); };
    $("waReset").onclick = async () => {
      if (!confirm("سيتم حذف حساب المدير الحالي والعودة لخطوة إنشاء حساب جديد (البيانات الأخرى محفوظة). هل تريد المتابعة؟")) return;
      try {
        const r = await api("/api/setup/reset-manager", { method: "POST", body: {} });
        localStorage.removeItem(TOKEN_KEY);
        wizardOverride = null;
        renderAuth(r.setup, "تمت إعادة التعيين — أنشئ حساب المدير من جديد.", true);
      } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
    };
    $("waSubmit").onclick = async () => {
      try {
        const key = $("waKey").value.trim();
        if (!key) throw new Error("الرجاء لصق مفتاح التنشيط");
        const r = await api("/api/setup/activate", { method: "POST", body: { key } });
        wizardOverride = null;
        renderAuth(r.setup, "تم تفعيل النظام بنجاح على هذا الجهاز.", true);
      } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
    };
  } else if (state === "needs_config") {
    $("authBody").innerHTML = `
      <div class="muted small">نوع النشاط التجاري:</div>
      <div class="choice-grid" id="wcChoices">${BUSINESS_TYPES.map(([k, label]) =>
        `<div class="choice ${k === bizType ? "sel" : ""}" data-biz="${k}">${label}</div>`).join("")}</div>
      <div class="row">
        <label>الدولة<input id="wcCountry" value="SY" /></label>
        <label>اللغة<select id="wcLang"><option value="ar">العربية</option><option value="en">English</option></select></label>
        <label>العملة<input id="wcCurrency" value="SYP" /></label>
        <label>سعر الصرف يدويًا<input id="wcRate" type="number" step="0.0001" value="1" /></label>
      </div>
      <details class="advanced-box"><summary>إعدادات تقنية (اختياري — للمزامنة السحابية)</summary>
        <div class="row" style="margin-top:8px">
          <label>الفرع (UUID اختياري)<input id="wcBranch" dir="ltr" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" /></label>
          <label>المستودع (UUID اختياري)<input id="wcWarehouse" dir="ltr" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" /></label>
          <label>الطرفية (UUID اختياري)<input id="wcTerminal" dir="ltr" /></label>
        </div>
        <div class="muted small">اتركها فارغة إذا لم تربط سحابة الآن؛ يمكن إضافتها لاحقًا من الإعدادات.</div>
      </details>
      <div class="muted small" style="margin-top:8px">طرق الدفع المسموحة:</div>
      <div class="row">${[{ v: "cash", l: "نقدًا" }, { v: "sham_cash", l: "شام كاش" }, { v: "card", l: "بطاقة" }, { v: "credit", l: "آجل" }].map((p) =>
        `<label class="inline"><input type="checkbox" class="wcPay" value="${p.v}" checked /> ${p.l}</label>`).join("")}</div>
      <div class="row">
        <label class="inline"><input type="checkbox" id="wcTax" /> تفعيل الضريبة (معطّلة افتراضيًا)</label>
        <label id="wcTaxNameWrap">اسم الضريبة<input id="wcTaxName" value="VAT" disabled /></label>
        <label id="wcTaxRateWrap">النسبة %<input id="wcTaxRate" type="number" step="0.01" value="0" disabled /></label>
      </div>
      <div class="row" style="margin-top:10px">
        <button id="wcBack" class="ghost" type="button">رجوع</button>
        <button id="wcSubmit" class="primary">حفظ التهيئة والمتابعة</button>
      </div>`;
    $("wcBack").onclick = () => { wizardOverride = "needs_activation"; renderAuth(setup); };
    $("wcChoices").querySelectorAll("[data-biz]").forEach((el) => el.onclick = () => {
      bizType = el.getAttribute("data-biz");
      $("wcChoices").querySelectorAll(".choice").forEach((c) => c.classList.remove("sel"));
      el.classList.add("sel");
    });
    const syncTax = () => { const on = $("wcTax").checked; $("wcTaxName").disabled = !on; $("wcTaxRate").disabled = !on; };
    $("wcTax").onchange = syncTax; syncTax();
    $("wcSubmit").onclick = async () => {
      try {
        const r = await api("/api/setup/config", { method: "POST", body: {
          business_type: bizType, country: $("wcCountry").value.trim(), language: $("wcLang").value,
          currency_code: $("wcCurrency").value.trim(), exchange_rate: $("wcRate").value,
          branch_id: $("wcBranch").value.trim(), warehouse_id: $("wcWarehouse").value.trim(), terminal_id: $("wcTerminal").value.trim(),
          payment_methods: [...document.querySelectorAll(".wcPay:checked")].map((c) => c.value),
          tax_enabled: $("wcTax").checked, tax_name: $("wcTaxName").value.trim(), tax_rate: $("wcTaxRate").value,
        } });
        config = r.config;
        renderAuth(r.setup, "تم حفظ إعدادات النشاط التجاري.", true);
      } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
    };
  } else if (state === "needs_extra_users") {
    extraRows = [{ username: "", display_name: "", password: "", role: "cashier" }];
    renderExtraUsers(setup);
  } else {
    $("authBody").innerHTML = `
      <div class="row">
        <label>اسم المستخدم / الإيميل<input id="wlUser" autocomplete="username" /></label>
        <label>كلمة المرور<input id="wlPass" type="password" autocomplete="current-password" /></label>
      </div>
      <button id="wlSubmit" class="primary">دخول</button>`;
    $("wlSubmit").onclick = async () => {
      try {
        const r = await api("/api/auth/login", { method: "POST", body: { username: $("wlUser").value.trim(), password: $("wlPass").value } });
        localStorage.setItem(TOKEN_KEY, r.token);
        await enterApp();
      } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
    };
  }
}

function renderExtraUsers(setup) {
  $("authBody").innerHTML = `
    <div id="extraRows">${extraRows.map((u, i) => `
      <div class="user-row" data-i="${i}">
        <div class="row">
          <label>اسم المستخدم / الإيميل<input data-f="username" value="${esc(u.username)}" /></label>
          <label>الاسم الظاهر<input data-f="display_name" value="${esc(u.display_name)}" /></label>
          <label>كلمة المرور<input data-f="password" type="password" /></label>
          <label>الدور<select data-f="role">
            <option value="cashier" ${u.role === "cashier" ? "selected" : ""}>كاشير</option>
            <option value="manager" ${u.role === "manager" ? "selected" : ""}>مدير</option>
          </select></label>
        </div>
      </div>`).join("")}</div>
    <div class="row">
      <button id="exBack" class="ghost" type="button">رجوع</button>
      <button id="exAdd" class="ghost">+ إضافة حساب آخر</button>
      <button id="exSkip" class="ghost">تخطّى (لاحقًا)</button>
      <button id="exFinish" class="primary">حفظ وفتح النظام</button>
    </div>`;
  $("authBody").querySelectorAll(".user-row").forEach((row) => {
    const i = Number(row.getAttribute("data-i"));
    row.querySelectorAll("[data-f]").forEach((inp) => inp.addEventListener("input", () => { extraRows[i][inp.getAttribute("data-f")] = inp.value; }));
  });
  $("exBack").onclick = () => { wizardOverride = "needs_config"; renderAuth(setup); };
  $("exAdd").onclick = () => {
    extraRows.push({ username: "", display_name: "", password: "", role: "cashier" });
    renderExtraUsers(setup);
  };
  async function finish(skip) {
    try {
      const users = skip ? [] : extraRows.filter((u) => u.username.trim());
      const r = await api("/api/setup/extra-users", { method: "POST", body: skip ? { skip: true } : { users } });
      await enterApp(r.setup);
    } catch (e) { setMsg("authMsg", friendlyError(e.message), false); }
  }
  $("exSkip").onclick = () => finish(true);
  $("exFinish").onclick = () => finish(false);
}

// ---------------- Main app ----------------
function renderEntry(me) {
  if (me?.user) {
    if (me.setup?.activation_effective) enterApp();
    else renderAuth(me.setup);
    return;
  }
  renderAuth(me?.setup?.state === "needs_manager" ? me.setup : { state: "ready" });
}

async function enterApp() {
  const me = await api("/api/auth/me");
  if (!me.user || !me.setup?.activation_effective) {
    renderEntry(me);
    return;
  }
  currentUser = me.user;
  currentState = me.setup;
  $("authShell").hidden = true;
  $("appShell").hidden = false;
  const isManager = currentUser.role === "manager";
  document.querySelectorAll(".manager-only").forEach((el) => { el.hidden = !isManager; });
  $("actorBadge").textContent = `${currentUser.name} (${isManager ? "مدير" : "كاشير"})`;
  $("actorBadge").className = "badge role";
  $("statusLine").textContent = `مرحبًا ${currentUser.name} • يعمل محليًا على هذا الجهاز • ${me.cloud?.signedIn ? "السحابة متصلة" : "السحابة غير متصلة (أوفلاين)"}`;
  $("sideTenant").textContent = `مرحبًا ${currentUser.name} • تشغيل محلي`;
  $("cur").textContent = (config.currency_code || "SYP");
  refreshShiftInfo(me.activeShiftId);
  await loadSettings();
  await doSearch();
  await refreshSync();
  await window.TadberModules?.init();
  refreshLinkIndicators();
}

function renderActivationInfo(a, policyUrl) {
  if (!a) { $("activationInfo").textContent = ""; return; }
  const parts = [
    `المستأجر: ${a.tid}`,
    `الباقة: ${a.plan}`,
    `الحد الأقصى للمستخدمين: ${a.max_users}`,
    a.max_devices ? `الحد الأقصى للأجهزة: ${a.max_devices}` : null,
    `الانتهاء: ${a.exp || "بدون انتهاء"}`,
    a.revoked ? "الحالة: مُلغى — التطبيق متوقف حتى استعادة التنشيط" : (a.expired ? "الحالة: منتهي — التطبيق متوقف حتى تجديد التنشيط" : "الحالة: فعّال"),
    policyUrl ? `السياسة السحابية: ${policyUrl}` : "السياسة السحابية: غير مضبوطة (التحكم بالأوامر الموقّعة يعمل أوفلاين)",
  ].filter(Boolean);
  $("activationInfo").innerHTML = parts.map(esc).join(" • ");
}
function syncTaxUI() {
  const on = $("setTaxEnabled").checked;
  $("setTaxName").disabled = !on;
  $("setTaxRate").disabled = !on;
}

function renderExchangeRates(items) {
  const el = $("dashFxList");
  if (!el) return;
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) { el.innerHTML = '<div class="muted small">لا توجد أسعار صرف محفوظة بعد. أضف USD → SYP كمثال.</div>'; return; }
  el.innerHTML = rows.map((r) => `<div class="item"><div><div class="name">${esc(r.from_currency)} → ${esc(r.to_currency)}</div><div class="meta">السعر: ${esc(r.rate)} | ${r.is_active ? 'نشط' : 'موقوف'} | ${esc(fmtShortTime(r.updated_at))}</div></div><span class="pill">${esc(r.source || 'table')}</span></div>`).join('');
  const base = String((config.base_currency_code || 'USD')).toUpperCase();
  const sale = String((config.currency_code || 'SYP')).toUpperCase();
  const match = rows.find((r) => String(r.from_currency).toUpperCase()===base && String(r.to_currency).toUpperCase()===sale) || rows[0];
  if (match) {
    if ($("dashFxFrom")) $("dashFxFrom").value = match.from_currency;
    if ($("dashFxTo")) $("dashFxTo").value = match.to_currency;
    if ($("dashFxRate")) $("dashFxRate").value = match.rate;
  } else {
    if ($("dashFxFrom")) $("dashFxFrom").value = base;
    if ($("dashFxTo")) $("dashFxTo").value = sale;
  }
}

async function saveQuickExchangeRate() {
  if (!currentUser || currentUser.role !== 'manager') return setMsg('dashFxMsg', 'هذه العملية للمدير فقط.', false);
  try {
    const body = {
      from_currency: ($("dashFxFrom")?.value || 'USD').trim().toUpperCase(),
      to_currency: ($("dashFxTo")?.value || 'SYP').trim().toUpperCase(),
      rate: Number($("dashFxRate")?.value || 0),
      is_active: true,
    };
    const r = await api('/api/exchange-rates', { method: 'POST', body });
    window.__tadberExchangeRates = r.items || [];
    const base = String((config.base_currency_code || 'USD')).toUpperCase();
    const sale = String((config.currency_code || 'SYP')).toUpperCase();
    if (body.from_currency === base && body.to_currency === sale) {
      config.exchange_rate = String(body.rate);
      if ($("setRate")) $("setRate").value = String(body.rate);
      $("cur").textContent = config.currency_code || sale;
    }
    renderExchangeRates(window.__tadberExchangeRates);
    setMsg('dashFxMsg', 'تم حفظ سعر الصرف ✓ سيُستخدم للأسعار الجديدة/المرتبطة بالصرف (الفواتير القديمة محفوظة).', true);
    await loadAudit();
  } catch (e) { setMsg('dashFxMsg', friendlyError(e.message), false); }
}

async function loadSettings() {
  try {
    const s = await api("/api/settings");
    config = s.config || {};
    window.__tadberExchangeRates = s.exchange_rates || [];
    $("cur").textContent = config.currency_code || "SYP";
    $("setBusiness").value = config.business_type || "general";
    $("setCurrency").value = config.currency_code || "SYP";
    $("setRate").value = config.exchange_rate || 1;
    if ($("setBaseCurrency")) $("setBaseCurrency").value = config.base_currency_code || "USD";
    $("setBranch").value = config.branch_id || "";
    $("setWarehouse").value = config.warehouse_id || "";
    $("setTerminal").value = config.terminal_id || "";
    $("setPayments").value = (config.payment_methods || []).join(", ");
    $("setTaxEnabled").checked = !!config.tax_enabled;
    $("setTaxName").value = config.tax_name || "VAT";
    $("setTaxRate").value = config.tax_rate || 0;
    $("payMethod").value = (config.payment_methods || [])[0] || "cash";
    renderActivationInfo(s.activation, s.licensePolicyUrl);
    syncTaxUI();
    renderExchangeRates(window.__tadberExchangeRates);
  } catch {}
}

function refreshShiftInfo(activeShiftId) {
  $("shiftInfo").textContent = activeShiftId
    ? `وردية مفتوحة: ${String(activeShiftId).slice(0, 8)}`
    : "لا توجد وردية مفتوحة محليًا.";
}

function refreshLinkIndicators() {
  if (!$("posLinkBadge")) return;
  $("posLinkBadge").textContent = "الربط المحلي: مخزون + قيد تلقائي + إشعارات (حسب القواعد النشطة)";
}

const OUTBOX_LABELS = {
  pending: "بانتظار المزامنة", synced: "متزامن", synced_duplicate: "متزامن (مكرر)",
  error: "خطأ", skipped_unknown_type: "محلي فقط (نوع غير مدعوم سحابيًا)",
  skipped_local_only: "محلي فقط (لا يوجد ربط سحابي مطابق)",
};
const CAP_STATE_LABELS = {
  available: "متاحة سحابيًا", local_only: "محلي فقط — الجدول غير مطبّق",
  unauthorized: "محلي فقط — صلاحية السحابة غير كافية",
  offline: "تعذّر فحص السحابة", not_configured: "محلي فقط — لم تُضبط السحابة",
  not_signed_in: "محلي فقط — لم يُسجّل مدير سحابي",
};

async function refreshSync({ refreshCaps = false } = {}) {
  if (!currentUser || currentUser.role !== "manager") {
    $("syncBadge").textContent = "محلي فقط";
    return;
  }
  try {
    const s = await api("/api/sync/status");
    $("syncBadge").textContent = `معلّق: ${s.pending} | محلي فقط: ${s.localOnly || 0} | تعارض: ${s.conflicts}`;
    $("syncInfo").textContent = `آخر سحب: ${fmtShortTime(s.lastPull)} | آخر مزامنة: ${fmtShortTime(s.lastSync)} | أخطاء: ${s.errors} | معلّق: ${s.pending} | محلي فقط: ${s.localOnly || 0} | تعارضات: ${s.conflicts}`;
    refreshShiftInfo(s.activeShiftId);
    const out = await api("/api/sync/outbox");
    $("outbox").innerHTML = (out.items || []).slice(0, 20).map((e) => `<div class="item"><div><div class="name">${esc(e.event_type)}</div><div class="meta">${esc(String(e.id).slice(0, 8))} — ${esc(fmtShortTime(e.created_at))}</div></div><div class="log-details" title="${esc(e.last_error || "")}">${esc(OUTBOX_LABELS[e.status] || e.status)}${e.last_error ? ` — <span class="sys-error">${esc(friendlyError(e.last_error, ""))}</span>` : ""}</div></div>`).join("") || '<div class="muted small">لا توجد أحداث.</div>';
    const conf = await api("/api/conflicts");
    $("conflicts").innerHTML = (conf.items || []).slice(0, 30).map((c) => `<div class="item"><div><div class="name">${esc(c.kind)}</div><div class="meta">${esc(c.message)}</div></div><div>${c.resolved_at ? '<span class="meta">تمت المعالجة</span>' : `<button class="ghost" data-resolve="${esc(c.id)}">تجاوز</button>`}</div></div>`).join("") || '<div class="muted small">لا توجد تعارضات.</div>';
    $("conflicts").querySelectorAll("[data-resolve]").forEach((b) => b.addEventListener("click", async () => {
      await api("/api/conflicts/resolve", { method: "POST", body: { id: b.getAttribute("data-resolve"), note: "resolved from UI" } });
      await refreshSync(); await loadAudit();
    }));
    const cs = await api("/api/cloud/session");
    $("cloudStatus").textContent = cs.signedIn ? `متصل بـ ${cs.email}` : "غير متصل بالسحابة — البيع يعمل محليًا.";
    $("sideCloudHint").textContent = cs.signedIn ? "السحابة متصلة (مزامنة اختيارية)" : "محلي فقط";
    try {
      const caps = await api("/api/sync/capabilities" + (refreshCaps ? "?refresh=1" : ""));
      $("cloudCaps").innerHTML = (caps.items || []).map((c) => `<div class="item"><div class="name">${esc(c.label)}</div><div class="log-details" title="${esc(c.reason)}">${esc(CAP_STATE_LABELS[c.state] || c.state)}${c.reason ? " — " + esc(friendlyError(c.reason, "")) : ""}</div></div>`).join("");
    } catch (e) { $("cloudCaps").textContent = friendlyError(e.message, "تعذّر فحص توفر السحابة — يعمل التطبيق محليًا."); }
    window.TadberModules?.refreshSummary().catch(() => {});
    refreshLinkIndicators();
  } catch (e) { setMsg("syncMsg", friendlyError(e.message, "تعذّر تحديث حالة المزامنة"), false); }
}

function actionLabel(action) {
  const map = {
    "auth.login": "تسجيل دخول", "auth.logout": "تسجيل خروج", "auth.login.failed": "محاولة دخول فاشلة",
    "pos.sale.created": "حفظ فاتورة بيع", "pos.return.created": "حفظ مرتجع", "pos.shift.opened": "فتح وردية", "pos.shift.closed": "إغلاق وردية",
    "user.created": "إنشاء حساب", "user.updated": "تعديل حساب", "settings.updated": "تعديل الإعدادات", "setup.configured": "حفظ التهيئة",
    "setup.activated": "تنشيط النظام", "setup.activation.failed": "فشل تنشيط", "setup.manager.created": "إنشاء حساب المدير",
    "activation.command.applied": "تطبيق أمر ترخيص", "activation.command.failed": "فشل أمر ترخيص", "activation.policy.checked": "فحص سياسة الترخيص",
    "cloud.session.connected": "ربط السحابة", "cloud.session.disconnected": "فصل السحابة",
    "sync.run": "مزامنة", "sync.catalog.pulled": "سحب كتالوج", "sync.stock.pulled": "سحب مخزون", "sync.outbox.pushed": "دفع العمليات",
    "conflict.resolved": "معالجة تعارض", "pos.receipt.printed": "طباعة إيصال", "pos.drawer.opened": "فتح الدرج", "pos.drawer.failed": "فشل فتح الدرج",
  };
  return map[action] || action;
}
async function loadAudit() {
  if (!currentUser || currentUser.role !== "manager") return;
  try {
    const q = new URLSearchParams();
    if ($("logActor").value.trim()) q.set("actor", $("logActor").value.trim());
    if ($("logAction").value.trim()) q.set("action", $("logAction").value.trim());
    const r = await api("/api/audit?" + q.toString());
    const items = r.items || [];
    $("auditLog").innerHTML = items.map((l) => {
      const details = l.details_json ? JSON.stringify(l.details_json) : "";
      return `<div class="log-row">
        <div class="log-cell" data-label="الوقت"><span class="mono">${esc(fmtShortTime(l.created_at))}</span></div>
        <div class="log-cell" data-label="المستخدم"><strong>${esc(l.actor_name || "—")}</strong></div>
        <div class="log-cell" data-label="الدور"><span class="pill ${l.actor_role === "manager" ? "pill-mgr" : "pill-cash"}">${esc(l.actor_role === "manager" ? "مدير" : l.actor_role === "cashier" ? "كاشير" : l.actor_role || "—")}</span></div>
        <div class="log-cell" data-label="العملية"><div>${esc(actionLabel(l.action))}</div><div class="muted small mono">${esc(l.action || "")}</div></div>
        <div class="log-cell log-details" data-label="التفاصيل">${esc(details)}</div>
      </div>`;
    }).join("") || '<div class="muted small" style="padding:10px">لا توجد عمليات مسجلة.</div>';
  } catch (e) { setMsg("auditMsg", friendlyError(e.message), false); }
}

async function loadUsers() {
  if (!currentUser || currentUser.role !== "manager") return;
  try {
    const r = await api("/api/users");
    $("usersList").innerHTML = (r.items || []).map((u) => `<div class="item">
      <div><div class="name">${esc(u.display_name)} <span class="meta">(${esc(u.role === "manager" ? "مدير" : "كاشير")})</span></div>
      <div class="meta">${esc(u.username)} | ${u.is_active ? "نشط" : "معطّل"} | أُنشئ: ${esc(fmtShortTime(u.created_at))}</div></div>
      <div><button class="ghost" data-role="${esc(u.id)}">${u.role === "manager" ? "تحويل لكاشير" : "تحويل لمدير"}</button>
      <button class="ghost" data-toggle="${esc(u.id)}">${u.is_active ? "تعطيل" : "تفعيل"}</button></div></div>`).join("");
    $("usersList").querySelectorAll("[data-role]").forEach((b) => b.onclick = async () => {
      const u = (r.items || []).find((x) => x.id === b.getAttribute("data-role"));
      await api("/api/users/" + encodeURIComponent(u.id), { method: "PATCH", body: { role: u.role === "manager" ? "cashier" : "manager" } });
      await loadUsers(); await loadAudit();
    });
    $("usersList").querySelectorAll("[data-toggle]").forEach((b) => b.onclick = async () => {
      const u = (r.items || []).find((x) => x.id === b.getAttribute("data-toggle"));
      try {
        await api("/api/users/" + encodeURIComponent(u.id), { method: "PATCH", body: { is_active: !u.is_active } });
        await loadUsers(); await loadAudit();
      } catch (e) { setMsg("usersMsg", friendlyError(e.message), false); }
    });
  } catch (e) { setMsg("usersMsg", friendlyError(e.message), false); }
}

function renderCatalog(items) {
  $("catalog").innerHTML = (items || []).map((v) => `<div class="item">
    <div><div class="name">${esc(v.name || v.sku || v.id)}</div><div class="meta">${esc(v.sku || "")} ${v.barcode ? `| ${esc(v.barcode)}` : ""} | <span class="muted small">${esc(v.pricing_mode === 'fx' ? ('مرتبط صرف ' + (v.fx_currency || v.currency_code || '')) : 'ثابت')}</span> | ${esc(v.currency_code || config.currency_code || "")} ${money(v.price)}</div></div>
    <button class="ghost" data-add="${esc(v.id)}">إضافة</button>
  </div>`).join("") || '<div class="muted small">لا توجد أصناف. اسحب الكتالوج من السحابة أو أضف أصنافاً من قسم المنتجات.</div>';
  $("catalog").querySelectorAll("[data-add]").forEach((btn) => btn.addEventListener("click", () => {
    const v = items.find((x) => x.id === btn.getAttribute("data-add")); if (v) addToCart(v);
  }));
}
async function addToCart(v) {
  const ex = cart.find((l) => l.variant_id === v.id);
  if (ex) { ex.qty += 1; renderCart(); return; }
  try {
    const r = await api("/api/pricing/resolve?variant_id=" + encodeURIComponent(v.id) + "&qty=1");
    if (!r.ok) throw new Error(r.error || "تعذر احتساب السعر");
    cart.push({
      variant_id: v.id, name: v.name || v.sku || v.id, sku: v.sku, qty: 1,
      unit_price: Number(r.unit_price || 0),
      discount_amount: 0, tax_amount: 0,
      price_snapshot: {
        pricing_mode: r.pricing_mode, base_amount: r.base_amount, base_currency: r.base_currency,
        target_currency: r.target_currency, rate_used: r.rate_used, rate_source: r.rate_source,
        rounding_rule: r.rounding_rule, raw_unit_price: r.raw_unit_price, unit_price_final: r.unit_price,
      },
    });
    renderCart();
  } catch (e) { setMsg("saleMsg", friendlyError(e.message), false); }
}
function renderCart() {
  $("cart").innerHTML = cart.map((l, i) => `<div class="item">
    <div><div class="name">${esc(l.name)}</div><div class="meta">${esc(l.sku || "")} | ${money(l.unit_price)}</div></div>
    <div style="display:flex;gap:6px;align-items:center">
      <input class="qty" type="number" min="1" step="1" value="${l.qty}" data-qty="${i}" />
      <div class="meta">${money(l.qty * l.unit_price)}</div>
      <button class="ghost" data-rm="${i}">حذف</button>
    </div>
  </div>`).join("") || '<div class="muted small">السلة فارغة.</div>';
  $("cart").querySelectorAll("[data-rm]").forEach((b) => b.addEventListener("click", () => { cart.splice(Number(b.getAttribute("data-rm")), 1); renderCart(); }));
  $("cart").querySelectorAll("[data-qty]").forEach((inp) => inp.addEventListener("change", () => { const i = Number(inp.getAttribute("data-qty")); cart[i].qty = Math.max(1, Number(inp.value || 1)); renderCart(); }));
  const total = cart.reduce((s, l) => s + l.qty * l.unit_price - Number(l.discount_amount || 0) + Number(l.tax_amount || 0), 0);
  $("total").textContent = money(total);
  $("payAmount").value = money(total);
}
async function doSearch() {
  const q = $("search").value.trim();
  const r = await api("/api/catalog/search?q=" + encodeURIComponent(q));
  renderCatalog(r.items || []);
}
async function saveSale() {
  if (!cart.length) return setMsg("saleMsg", "أضف صنفًا واحدًا على الأقل إلى السلة قبل حفظ الفاتورة.", false);
  if (!config.branch_id || !config.warehouse_id) return setMsg("saleMsg", "قبل الحفظ: اضبط الفرع والمستودع من صفحة الإعدادات (للمدير فقط).", false);
  const total = cart.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const payload = {
    branch_id: config.branch_id, warehouse_id: config.warehouse_id,
    currency_code: config.currency_code || "SYP", exchange_rate: Number(config.exchange_rate || 1),
    note: $("note").value.trim() || null, allow_negative: false,
    local_invoice_no: `LOCAL-${Date.now()}`,
    lines: cart.map((l) => ({ variant_id: l.variant_id, qty: l.qty, unit_price: l.unit_price, discount_amount: l.discount_amount, tax_amount: l.tax_amount, price_snapshot: l.price_snapshot || null })),
    payments: [{ method_name: $("payMethod").value.trim() || "cash", amount: Number($("payAmount").value || total), currency_code: config.currency_code || "SYP" }],
  };
  try {
    if (!saleIdem) saleIdem = `sale_${uid()}`;
    payload.idempotency_key = saleIdem;
    const r = await api("/api/sales", { method: "POST", body: payload });
    lastReceipt = { ...payload, id: r.id, total: Number(r.total ?? total), currency_code: r.currency_code || payload.currency_code, lines: r.lines || payload.lines };
    const linked = [];
    if (r.links?.journalEntries?.length) linked.push("قيد محاسبي");
    if (r.links?.notifications?.length) linked.push("إشعار");
    setMsg("saleMsg", `تم حفظ فاتورة البيع محليًا (رقم ${r.id.slice(0, 8)})${linked.length ? " — " + linked.join(" + ") : ""}`, true);
    cart = []; saleIdem = null; $("note").value = ""; renderCart();
    await refreshSync(); await loadAudit();
    window.TadberModules?.refreshSummary().catch(() => {});
  } catch (e) { setMsg("saleMsg", friendlyError(e.message), false); }
}
function printReceipt() {
  if (!lastReceipt) return setMsg("saleMsg", "لا يوجد إيصال محفوظ بعد.", false);
  const w = window.open("", "_blank", "width=420,height=700");
  if (!w) return setMsg("saleMsg", "تعذر فتح نافذة الطباعة.", false);
  const rows = lastReceipt.lines.map((l) => `<tr><td>${esc(l.variant_id.slice(0, 8))}</td><td>${l.qty}</td><td>${money(l.unit_price)}</td><td>${money(l.qty * l.unit_price)}</td></tr>`).join("");
  w.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>إيصال</title>
  <style>body{font-family:Tahoma,Arial,sans-serif;padding:16px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ddd;padding:6px;font-size:12px;text-align:right}</style></head>
  <body><h3>تدبير — إيصال بيع (محلي)</h3><div>رقم: ${esc(lastReceipt.id)}</div><div>${new Date().toLocaleString("en-GB")}</div>
  <table><thead><tr><th>الصنف</th><th>كمية</th><th>سعر</th><th>إجمالي</th></tr></thead><tbody>${rows}</tbody></table>
  <p><strong>الإجمالي: ${money(lastReceipt.total)} ${esc(lastReceipt.currency_code || "")}</strong></p>
  <script>window.print();<\/script></body></html>`);
  w.document.close();
  api("/api/audit/client-event", { method: "POST", body: { action: "pos.receipt.printed", note: lastReceipt.id } }).catch(() => {});
}
async function openDrawer() {
  if (!navigator.serial?.requestPort) {
    await api("/api/audit/client-event", { method: "POST", body: { action: "pos.drawer.failed", note: "Web Serial unsupported" } }).catch(() => {});
    return setMsg("saleMsg", "هذا المتصفح لا يدعم الاتصال المباشر بالدرج. وصّل الطابعة/الدرج عبر جسر محلي أو استخدم طابعة متصلة.", false);
  }
  if (!window.confirm("فتح درج النقد الآن؟")) return;
  try {
    const b = new Uint8Array([27, 112, 0, 25, 250]);
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 9600 });
    const writer = port.writable?.getWriter();
    if (writer) { await writer.write(b); writer.releaseLock(); }
    await port.close();
    await api("/api/audit/client-event", { method: "POST", body: { action: "pos.drawer.opened" } }).catch(() => {});
    setMsg("saleMsg", "تم إرسال أمر فتح درج النقد إلى الجهاز المتصل.", true);
  } catch (e) {
    await api("/api/audit/client-event", { method: "POST", body: { action: "pos.drawer.failed", note: e.message } }).catch(() => {});
    setMsg("saleMsg", friendlyError(e.message, "تعذّر فتح درج النقد"), false);
  }
}
async function openShift() {
  try {
    const body = { branch_id: config.branch_id, terminal_id: config.terminal_id || null, opening_cash: Number($("openingCash").value || 0), note: "local open" };
    if (!body.branch_id || !body.terminal_id) return setMsg("shiftMsg", "أدخل الفرع والطرفية من إعدادات المدير أولًا.", false);
    await api("/api/shifts/open", { method: "POST", body });
    setMsg("shiftMsg", "تم فتح الوردية محليًا؛ تُزامن تلقائيًا عند توفر الاتصال.", true);
    await refreshSync(); await loadAudit();
  } catch (e) { setMsg("shiftMsg", friendlyError(e.message), false); }
}
async function closeShift() {
  try {
    await api("/api/shifts/close", { method: "POST", body: { closing_cash: Number($("closingCash").value || 0), note: "local close" } });
    setMsg("shiftMsg", "تم إقفال الوردية وحفظها محليًا.", true);
    await refreshSync(); await loadAudit();
  } catch (e) { setMsg("shiftMsg", friendlyError(e.message), false); }
}

// ---------------- Wiring ----------------
$("btnSaveSettings").onclick = async () => {
  try {
    await api("/api/settings", { method: "POST", body: {
      business_type: $("setBusiness").value,
      currency_code: $("setCurrency").value.trim(),
      base_currency_code: $("setBaseCurrency") ? $("setBaseCurrency").value.trim().toUpperCase() : undefined,
      exchange_rate: $("setRate").value,
      branch_id: $("setBranch").value.trim(),
      warehouse_id: $("setWarehouse").value.trim(),
      terminal_id: $("setTerminal").value.trim(),
      payment_methods: $("setPayments").value.split(",").map((x) => x.trim()).filter(Boolean),
      tax_enabled: $("setTaxEnabled").checked,
      tax_name: $("setTaxName").value.trim(),
      tax_rate: $("setTaxRate").value,
    } });
    await loadSettings(); await loadAudit();
    setMsg("settingsMsg", "تم حفظ الإعدادات محليًا بنجاح.", true);
  } catch (e) { setMsg("settingsMsg", friendlyError(e.message), false); }
};
if ($("btnDashSaveFx")) $("btnDashSaveFx").onclick = saveQuickExchangeRate;
$("btnAddUser").onclick = async () => {
  try {
    await api("/api/users", { method: "POST", body: {
      username: $("newUser").value.trim(), display_name: $("newUserName").value.trim(),
      password: $("newUserPass").value, role: $("newUserRole").value,
    } });
    $("newUser").value = ""; $("newUserName").value = ""; $("newUserPass").value = "";
    await loadUsers(); await loadAudit();
    setMsg("usersMsg", "تم إنشاء الحساب المحلي بنجاح.", true);
  } catch (e) { setMsg("usersMsg", friendlyError(e.message), false); }
};
$("btnCloudLogin").onclick = async () => {
  try {
    const r = await api("/api/cloud/login", { method: "POST", body: { email: $("cloudEmail").value.trim(), password: $("cloudPassword").value } });
    $("cloudPassword").value = "";
    setMsg("cloudMsg", `تم ربط السحابة: ${r.email}`, true);
    await refreshSync(); await loadAudit();
  } catch (e) { setMsg("cloudMsg", friendlyError(e.message), false); }
};
$("btnCloudLogout").onclick = async () => {
  try { await api("/api/cloud/logout", { method: "POST" }); setMsg("cloudMsg", "تم فصل السحابة.", true); await refreshSync(); await loadAudit(); }
  catch (e) { setMsg("cloudMsg", friendlyError(e.message), false); }
};
$("btnSync").onclick = async () => {
  setMsg("syncMsg", "جارٍ المزامنة...", null);
  try {
    const r = await api("/api/sync/run", { method: "POST", body: { warehouse_id: config.warehouse_id || "" } });
    const failed = (r.pushed?.results || []).filter((x) => x.status === "error");
    const msg = `المزامنة: ${r.pushed?.pushed ?? 0} حدث | سحب الكتالوج: ${r.catalog?.pulled ?? (r.catalog?.error ? "تعذّر" : 0)} | أخطاء: ${failed.length}` + (r.catalog?.error ? " (تعذّر سحب الكتالوج)" : "");
    setMsg("syncMsg", msg + (failed.length ? " — راجع Outbox والتعارضات" : ""), !failed.length);
    await refreshSync({ refreshCaps: true }); await loadAudit();
  } catch (e) { setMsg("syncMsg", friendlyError(e.message, "تعذّرت المزامنة"), false); }
};
$("btnSyncLogs").onclick = async () => {
  try { const r = await api("/api/sync/push-logs", { method: "POST" }); setMsg("syncMsg", `تم إرسال سجل العمليات للسحابة: ${r.pushed ?? r.count ?? "تم"}`, true); await refreshSync(); await loadAudit(); }
  catch (e) { setMsg("syncMsg", friendlyError(e.message), false); }
};
$("btnPullCatalog").onclick = async () => {
  setMsg("syncMsg", "جارٍ سحب الكتالوج من السحابة...", null);
  try {
    const r = await api("/api/sync/pull-catalog", { method: "POST" });
    setMsg("syncMsg", `تم سحب الكتالوج: ${r.pulled} صنف`, true);
    await refreshSync(); await loadAudit(); await window.TadberModules?.refresh();
  } catch (e) { setMsg("syncMsg", friendlyError(e.message), false); }
};
$("btnPosToStock").onclick = () => { location.hash = "#module/inventory.stock"; };
$("btnPosToJournals").onclick = () => { location.hash = "#module/accounting.journals"; };
$("btnPosToNotif").onclick = () => { location.hash = "#module/notifications.jobs"; };
$("btnApplyCommand").onclick = async () => {
  try {
    const command = $("licenseCommand").value.trim();
    if (!command) throw new Error("الصق الأمر الموقّع أولًا");
    const r = await api("/api/activation/command", { method: "POST", body: { command } });
    $("licenseCommand").value = "";
    setMsg("licenseMsg", `تم تطبيق أمر الترخيص (${r.cmd}) بنجاح. الترخيص فعّال الآن على هذا الجهاز.`, true);
    await loadSettings(); await loadAudit(); await refreshSync(); await window.TadberModules?.refresh();
  } catch (e) { setMsg("licenseMsg", friendlyError(e.message), false); }
};
$("btnCheckPolicy").onclick = async () => {
  try {
    const r = await api("/api/activation/policy/check", { method: "POST" });
    setMsg("licenseMsg", r.skipped ? "لم يُضبط رابط سياسة الترخيص السحابي على هذا الجهاز (يُضبط من إعدادات الخادم فقط)." : `تم فحص أمر الترخيص من السحابة: ${r.action || (r.applied ? "طُبّق أمر جديد" : "لا يوجد تحديث")}`, true);
    await loadSettings(); await loadAudit(); await refreshSync(); await window.TadberModules?.refresh();
  } catch (e) { setMsg("licenseMsg", friendlyError(e.message), false); }
};
$("setTaxEnabled").onchange = syncTaxUI;
$("btnLogFilter").onclick = () => loadAudit();
$("btnLogout").onclick = async () => {
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  localStorage.removeItem(TOKEN_KEY);
  currentUser = null; cart = [];
  const me = await api("/api/auth/me").catch(() => ({ setup: { state: "ready" } }));
  renderAuth(me.setup);
};
$("btnSearch").onclick = () => doSearch().catch((e) => setMsg("saleMsg", friendlyError(e.message), false));
$("search").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch().catch((er) => setMsg("saleMsg", friendlyError(er.message), false)); });
$("btnSave").onclick = saveSale;
$("btnPrint").onclick = printReceipt;
$("btnDrawer").onclick = openDrawer;
$("btnOpenShift").onclick = openShift;
$("btnCloseShift").onclick = closeShift;
window.addEventListener("online", refreshSync);
window.addEventListener("offline", refreshSync);

(async function init() {
  try {
    renderEntry(await api("/api/auth/me"));
  } catch (e) { renderAuth({ state: "ready" }, e.message, false); }
})();
