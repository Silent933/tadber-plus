import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getConfig, assertCloudConfig } from "./config.js";
import { openDb, q, transaction } from "./db.js";
import { signInWithPassword, CloudError, cloudFetch } from "./cloud.js";
import { activateLocal, activationSummary, hasFeature, checkDeviceLimit, revokeLocalKey, applySignedCommand, applySignedPolicy } from "./activation.js";
import {
  setupState, bootstrapManager, createLocalUser, updateLocalUser, listUsers,
  localLogin, localLogout, requireActor, requireManager, actorFromToken,
} from "./accounts.js";
import { logActivity, listActivity, pushActivityToCloud } from "./audit.js";
import { detectCapabilities } from "./cloud-sync.js";
import { listExchangeRates, upsertExchangeRate, resolveVariantPrice } from "./pricing.js";
import { buildReports, buildAccountLedger } from "./reports.js";
import { buildCatalogSnapshot, publishStoreSnapshot, pullWebOrders, listLocalWebOrders, processWebOrderToLocalSale } from "./web-store.js";
import { enqueueLocalSnapshot } from "./links.js";
import { MODULES, ACTIONS, MODULE_MAP, listModuleRows, enrichModuleRows, createModuleRow, updateModuleRow, applyModuleAction, moduleOptions, dashboardSummary } from "./local-modules.js";
import {
  getSession, saveSession, clearSession, activeTenantId, searchCatalog, lookupBarcode, localStock,
  createLocalSale, createLocalReturn, openLocalShift, closeLocalShift,
  syncStatus, pullCatalog, pullStock, pushOutbox, listOutbox, listConflicts, resolveConflict,
} from "./sync.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = getConfig();
const dbPath = process.env.TADBER_DB_PATH || path.join(process.cwd(), ".tadber", "pos-local.sqlite");
const db = openDb(dbPath);
const posDir = path.resolve(__dirname, "../../desktop-pos/public");

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "http://127.0.0.1",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(data);
}
async function readBody(req) {
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8"); if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new CloudError("Invalid JSON body", 400); }
}
function sessionToken(req) {
  const h = req.headers["x-tadber-session"];
  if (typeof h === "string" && h.trim()) return h.trim();
  const cookie = String(req.headers.cookie || "");
  const m = cookie.match(/(?:^|;\s*)tadber_session=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
function actor(req) { return requireActor(db, sessionToken(req)); }
function manager(req) { return requireManager(db, sessionToken(req)); }
function assertActivationEffective(action = "إجراء هذه العملية", { skipDeviceCheck = false } = {}) {
  const act = activationSummary(db);
  if (!act) throw new CloudError(`لم يتم تفعيل هذا الجهاز بعد. لا يمكن ${action} قبل إدخال مفتاح تنشيط موقّع من تَدبير.`, 403);
  if (act.revoked) throw new CloudError(`تم إيقاف تنشيط هذا الجهاز. لا يمكن ${action} قبل استيراد أمر استعادة موقّع.`, 403);
  if (act.expired) throw new CloudError(`انتهت صلاحية مفتاح التنشيط. لا يمكن ${action} قبل إدخال مفتاح/أمر تجديد موقّع.`, 403);
  if (skipDeviceCheck) return;
  const dev = checkDeviceLimit(db, act);
  if (!dev.ok) throw new CloudError(dev.error, 403);
}

const FEATURE_BY_GROUP = { hr: "hr", crm: "crm" };
function requireFeature(name, action) {
  if (!hasFeature(activationSummary(db), name)) {
    throw new CloudError(`مفتاح التنشيط الحالي لا يفعّل ${action}.`, 403);
  }
}

// Only setup, local auth and activation repair routes are reachable before activation.
const PRE_ACTIVATION_ROUTES = new Set([
  "GET /api/health",
  "GET /api/setup/state",
  "POST /api/setup/manager",
  "POST /api/setup/reset-manager",
  "POST /api/setup/activate",
  "POST /api/auth/login",
  "POST /api/login",
  "POST /api/auth/logout",
  "POST /api/logout",
  "GET /api/auth/me",
  "POST /api/activation/command",
  "POST /api/activation/policy/check",
]);

async function fetchCloudLicensePolicy() {
  if (!cfg.licensePolicyUrl) return { skipped: true, reason: "no_policy_url" };
  const res = await fetch(cfg.licensePolicyUrl, { cache: "no-store", headers: { "Accept": "application/json" } });
  if (!res.ok) throw new CloudError(`فشل جلب ملف سياسة الترخيص (${res.status})`, 502);
  const policy = await res.json();
  return applySignedPolicy(db, policy);
}

function serveStatic(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  let p = url.pathname === "/" ? "/index.html" : url.pathname;
  const file = path.normalize(path.join(posDir, p));
  if (!file.startsWith(posDir)) { res.writeHead(403); return res.end("Forbidden"); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("Not found"); }
  const ext = path.extname(file).toLowerCase();
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
  res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(res);
}

function getConfigView() {
  let config = {};
  try { config = JSON.parse(q.getMeta(db, "business_config") || "{}"); } catch {}
  return {
    business_type: config.business_type || "general",
    country: config.country || "SY",
    language: config.language || "ar",
    label: config.label || "",
    ...Object.fromEntries(["warehouse_id", "branch_id", "terminal_id", "currency_code", "exchange_rate", "base_currency_code", "tax_name", "tax_rate", "tax_enabled", "payment_methods"]
      .map((k) => [k, q.getMeta(db, k)])),
    currency_code: q.getMeta(db, "currency_code") || config.currency_code || "SYP",
    base_currency_code: q.getMeta(db, "base_currency_code") || config.base_currency_code || "USD",
    tax_enabled: q.getMeta(db, "tax_enabled") === "1",
    payment_methods: (() => { try { return JSON.parse(q.getMeta(db, "payment_methods") || "[]"); } catch { return []; } })(),
  };
}

function applySetupConfig(config, actorUser) {
  const allowedBusiness = ["cosmetics", "grocery", "clothing", "pharmacy", "restaurant", "general"];
  const businessType = String(config.business_type || "general");
  if (!allowedBusiness.includes(businessType)) throw new CloudError("نوع النشاط غير معروف", 400);
  const currencyCode = String(config.currency_code || "SYP").trim().toUpperCase() || "SYP";
  const country = String(config.country || "SY").trim().toUpperCase() || "SY";
  const language = ["ar", "en"].includes(config.language) ? config.language : "ar";
  const taxEnabled = !!config.tax_enabled;
  const taxRate = Number(config.tax_rate || 0);
  if (taxRate < 0 || taxRate > 100) throw new CloudError("نسبة الضريبة يجب أن تكون بين 0 و 100", 400);
  const paymentMethods = Array.isArray(config.payment_methods)
    ? config.payment_methods.map((x) => String(x).trim()).filter(Boolean).slice(0, 30)
    : ["cash", "sham_cash", "card", "credit"];
  const methodsJson = JSON.stringify(paymentMethods);
  const before = getConfigView();
  transaction(db, () => {
    q.setMeta(db, "business_config", JSON.stringify({ business_type: businessType, country, language, label: config.label || "" }));
    for (const [k, v] of Object.entries({
      country, language, currency_code: currencyCode,
      exchange_rate: String(Number(config.exchange_rate || 1)),
      tax_name: String(config.tax_name || "VAT"),
      tax_rate: String(taxRate),
      tax_enabled: taxEnabled ? "1" : "0",
      payment_methods: methodsJson,
      warehouse_id: String(config.warehouse_id || ""),
      branch_id: String(config.branch_id || ""),
      terminal_id: String(config.terminal_id || ""),
      config_done: "1",
    })) q.setMeta(db, k, v);
    // local users tenant id from activation
    const act = activationSummary(db);
    if (act?.tid) {
      db.prepare("update local_users set tenant_id=? where tenant_id is null").run(act.tid);
      db.prepare("update activity_logs set tenant_id=? where tenant_id is null").run(act.tid);
    }
  });
  logActivity(db, actorUser, "setup.configured", "settings", null, {
    before, after: getConfigView(),
  });
  return getConfigView();
}

async function handle(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const m = req.method || "GET";
  const p = url.pathname;
  try {
    if (p.startsWith("/api/") && !PRE_ACTIVATION_ROUTES.has(`${m} ${p}`)) {
      assertActivationEffective("استخدام التطبيق", { skipDeviceCheck: p === "/api/activation/command" });
    }
    // ---- health / setup ----
    if (m === "GET" && p === "/api/health") {
      return json(res, 200, { ok: true, dbPath, cloudConfigured: !!(cfg.supabaseUrl && cfg.supabaseAnonKey), setup: setupState(db).state, activated: !!activationSummary(db) });
    }
    if (m === "GET" && p === "/api/setup/state") return json(res, 200, setupState(db));

    if (m === "POST" && p === "/api/setup/manager") {
      const body = await readBody(req);
      const user = bootstrapManager(db, { username: body.username || body.email, display_name: body.display_name || body.name, password: body.password });
      logActivity(db, { id: user.id, name: user.display_name, role: "manager", tenant_id: null }, "setup.manager.created", "local_users", user.id, { after: user });
      const login = localLogin(db, user.username, body.password);
      return json(res, 200, { ok: true, user: login.user, token: login.token, setup: setupState(db) });
    }
    if (m === "POST" && p === "/api/setup/reset-manager") {
      const st = setupState(db);
      if (st.state !== "needs_activation") throw new CloudError("إعادة تعيين حساب المدير متاحة فقط قبل التنشيط", 403);
      const sales = db.prepare("select count(*) c from local_sales").get().c;
      const variants = db.prepare("select count(*) c from local_variants").get().c;
      if (sales || variants) throw new CloudError("لا يمكن إعادة التعيين بعد إدخال بيانات العمل", 403);
      const before = db.prepare("select id, username, display_name, role from local_users").all();
      transaction(db, () => {
        db.prepare("delete from local_sessions").run();
        db.prepare("delete from local_users").run();
      });
      logActivity(db, { id: "system", name: "النظام", role: "system", tenant_id: null },
        "setup.manager.reset", "local_users", null, { before });
      return json(res, 200, { ok: true, setup: setupState(db) });
    }
    if (m === "POST" && p === "/api/setup/activate") {
      const a = actor(req);
      if (a.role !== "manager") throw new CloudError("التنشيط للمدير فقط", 403);
      const body = await readBody(req);
      const result = activateLocal(db, body.key);
      if (!result.ok) {
        logActivity(db, a, "setup.activation.failed", "activation", null, { error: result.error });
        return json(res, 400, result);
      }
      const dev = checkDeviceLimit(db, activationSummary(db));
      if (!dev.ok) throw new CloudError(dev.error, 403);
      db.prepare("update local_users set tenant_id=? where tenant_id is null").run(result.payload.tid);
      db.prepare("update activity_logs set tenant_id=? where tenant_id is null").run(result.payload.tid);
      logActivity(db, a, "setup.activated", "activation", null, { tid: result.payload.tid, kid: result.payload.kid, plan: result.payload.plan, max_users: result.payload.max_users, exp: result.payload.exp });
      return json(res, 200, { ok: true, activation: result.payload, setup: setupState(db) });
    }
    if (m === "POST" && p === "/api/setup/config") {
      const a = manager(req);
      const body = await readBody(req);
      const config = applySetupConfig(body, a);
      return json(res, 200, { ok: true, config, setup: setupState(db) });
    }
    if (m === "POST" && p === "/api/setup/extra-users") {
      const a = manager(req);
      const body = await readBody(req);
      if (body.skip) {
        q.setMeta(db, "onboarding_users_done", "1");
        logActivity(db, a, "setup.extra_users.skipped", "settings", null, {});
      } else {
        const users = Array.isArray(body.users) ? body.users : [body];
        const created = [];
        for (const u of users) {
          if (!u.username && !u.email) continue;
          const createdUser = createLocalUser(db, { ...u, username: u.username || u.email, created_by: a.id }, activeTenantId(db));
          logActivity(db, a, "user.created", "local_users", createdUser.id, { after: createdUser, during_setup: true });
          created.push(createdUser);
        }
        q.setMeta(db, "onboarding_users_done", "1");
      }
      return json(res, 200, { ok: true, setup: setupState(db) });
    }

    // ---- local accounts ----
    if (m === "POST" && (p === "/api/auth/login" || p === "/api/login")) {
      const body = await readBody(req);
      try {
        const login = localLogin(db, body.username || body.email, body.password);
        logActivity(db, login.user, "auth.login", "local_users", login.user.id, { username: login.user.username });
        return json(res, 200, { ok: true, ...login, setup: setupState(db) });
      } catch (e) {
        try { logActivity(db, null, "auth.login.failed", "local_users", null, { username: String(body.username || body.email || "").trim().toLowerCase() }); } catch {}
        throw e;
      }
    }
    if (m === "POST" && (p === "/api/auth/logout" || p === "/api/logout")) {
      const token = sessionToken(req);
      const a = actorFromToken(db, token);
      if (a) logActivity(db, a, "auth.logout", "local_users", a.id, {});
      localLogout(db, token);
      return json(res, 200, { ok: true });
    }
    if (m === "GET" && p === "/api/auth/me") {
      const a = actorFromToken(db, sessionToken(req));
      const s = getSession(db);
      return json(res, 200, {
        user: a, setup: setupState(db), activeShiftId: q.getMeta(db, "active_shift_id") || null,
        cloud: s ? { signedIn: true, email: s.email, user_id: s.user_id, expires_at: s.expires_at } : { signedIn: false },
      });
    }

    // ---- manager-only users / audit / settings / activation admin ----
    if (m === "GET" && p === "/api/users") {
      manager(req);
      return json(res, 200, { items: listUsers(db), activation: activationSummary(db) });
    }
    if (m === "POST" && p === "/api/users") {
      const a = manager(req);
      const body = await readBody(req);
      const created = createLocalUser(db, { ...body, username: body.username || body.email, created_by: a.id }, activeTenantId(db));
      logActivity(db, a, "user.created", "local_users", created.id, { after: created });
      return json(res, 200, { ok: true, user: created });
    }
    if (m === "PATCH" && p.startsWith("/api/users/")) {
      const a = manager(req);
      const id = decodeURIComponent(p.slice("/api/users/".length));
      const body = await readBody(req);
      const changed = updateLocalUser(db, id, body, a);
      logActivity(db, a, "user.updated", "local_users", id, { before: changed.before, after: changed.after });
      return json(res, 200, { ok: true, ...changed });
    }
    if (m === "POST" && p === "/api/activation/revoke") {
      const a = manager(req);
      const body = await readBody(req);
      if (!body.kid && !body.key_fingerprint) throw new CloudError("kid أو key_fingerprint مطلوب", 400);
      revokeLocalKey(db, body);
      logActivity(db, a, "activation.revoked", "activation", null, { kid: body.kid || null, key_fingerprint: body.key_fingerprint || null, reason: body.reason || null });
      return json(res, 200, { ok: true });
    }
    if (m === "GET" && p === "/api/audit") {
      manager(req);
      const sp = url.searchParams;
      return json(res, 200, { items: listActivity(db, { actor: sp.get("actor"), action: sp.get("action"), from: sp.get("from"), to: sp.get("to"), limit: sp.get("limit") }) });
    }
    if (m === "GET" && p === "/api/audit/export") {
      manager(req);
      const items = listActivity(db, { actor: url.searchParams.get("actor"), action: url.searchParams.get("action"), limit: 1000 });
      const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = ["التوقيت,المستخدم,الدور,العملية,الكيان,المعرّف,التفاصيل"];
      for (const r of items) lines.push([r.created_at, r.actor_name, r.actor_role, r.action, r.entity_type, r.entity_id, r.details_json || ""].map(esc).join(","));
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="tadber-activity-log.csv"', "Cache-Control": "no-store" });
      return res.end("\ufeff" + lines.join("\r\n"));
    }
    if (m === "POST" && p === "/api/audit/client-event") {
      const a = actor(req);
      const body = await readBody(req);
      const action = String(body.action || "");
      if (!["pos.receipt.printed", "pos.drawer.opened", "pos.drawer.failed"].includes(action)) throw new CloudError("حدث غير مسموح", 400);
      logActivity(db, a, action, "pos_device", null, { note: body.note || null });
      return json(res, 200, { ok: true });
    }

    // ---- settings (read: any signed-in user, write: manager) ----
    if (m === "GET" && p === "/api/settings") {
      actor(req);
      return json(res, 200, { config: getConfigView(), activation: activationSummary(db), licensePolicyUrl: cfg.licensePolicyUrl || null, exchange_rates: listExchangeRates(db) });
    }
    if (m === "POST" && p === "/api/settings") {
      const a = manager(req);
      const body = await readBody(req);
      const before = getConfigView();
      for (const k of ["warehouse_id", "branch_id", "terminal_id", "currency_code", "exchange_rate", "base_currency_code", "tax_name", "tax_rate", "tax_enabled"]) {
        if (body[k] !== undefined) q.setMeta(db, k, String(body[k] ?? ""));
      }
      if (Array.isArray(body.payment_methods)) q.setMeta(db, "payment_methods", JSON.stringify(body.payment_methods.map(String).filter(Boolean)));
      if (Array.isArray(body.exchange_rates)) {
        for (const r of body.exchange_rates) {
          if (r && r.from_currency && r.to_currency && r.rate !== undefined && r.rate !== "") upsertExchangeRate(db, r, a);
        }
      } else if (body.from_currency && body.to_currency && body.rate !== undefined) {
        upsertExchangeRate(db, body, a);
      }
      if (body.currency_code || body.base_currency_code || body.exchange_rate !== undefined) {
        const base = String(body.base_currency_code || q.getMeta(db, "base_currency_code") || "USD").toUpperCase();
        const sale = String(body.currency_code || q.getMeta(db, "currency_code") || "SYP").toUpperCase();
        const rate = Number(body.exchange_rate || q.getMeta(db, "exchange_rate") || 0);
        if (base && sale && rate > 0 && base !== sale) { try { upsertExchangeRate(db, { from_currency: base, to_currency: sale, rate, is_active: true }, a); } catch {} }
      }
      logActivity(db, a, "settings.updated", "settings", null, { before, after: getConfigView() });
      return json(res, 200, { ok: true, config: getConfigView(), exchange_rates: listExchangeRates(db) });
    }
    if (m === "GET" && p === "/api/exchange-rates") {
      actor(req);
      return json(res, 200, { items: listExchangeRates(db), base_currency_code: q.getMeta(db, "base_currency_code") || "USD", currency_code: q.getMeta(db, "currency_code") || "SYP" });
    }
    if (m === "POST" && p === "/api/exchange-rates") {
      const a = manager(req);
      const body = await readBody(req);
      const item = upsertExchangeRate(db, body, a);
      logActivity(db, a, "exchange_rate.updated", "local_exchange_rates", item.id, { after: item });
      return json(res, 200, { ok: true, item, items: listExchangeRates(db) });
    }
    if (m === "GET" && p === "/api/pricing/resolve") {
      actor(req);
      const vid = String(url.searchParams.get("variant_id") || "");
      const variant = vid ? db.prepare("select * from local_variants where id=?").get(vid) : null;
      if (!variant) return json(res, 404, { error: "الصنف غير موجود" });
      const target = String(url.searchParams.get("currency_code") || q.getMeta(db, "currency_code") || "SYP");
      const r = resolveVariantPrice(db, variant, { targetCurrency: target, quantity: Number(url.searchParams.get("qty") || 1) });
      return json(res, 200, r);
    }
    if (m === "POST" && p === "/api/activation/command") {
      const a = manager(req);
      const body = await readBody(req);
      const result = applySignedCommand(db, body.command || body.key || body.token);
      if (!result.ok) {
        logActivity(db, a, "activation.command.failed", "activation", null, { error: result.error });
        return json(res, 400, result);
      }
      logActivity(db, a, "activation.command.applied", "activation", null, { cmd: result.cmd, changes: result.changes, reason: result.reason, detail: result.detail });
      return json(res, 200, { ok: true, ...result, setup: setupState(db) });
    }
    if (m === "POST" && p === "/api/activation/policy/check") {
      const a = manager(req); requireFeature("cloud_sync", "فحص سياسة الترخيص السحابية");
      const result = await fetchCloudLicensePolicy();
      logActivity(db, a, "activation.policy.checked", "activation", null, result);
      return json(res, 200, { ok: true, ...result, setup: setupState(db) });
    }

    // ---- cloud connection (manager only) ----
    if (m === "GET" && p === "/api/cloud/session") {
      manager(req); requireFeature("cloud_sync", "الاتصال بالسحابة");
      const s = getSession(db);
      return json(res, 200, { signedIn: !!s?.access_token, email: s?.email ?? null, user_id: s?.user_id ?? null, expires_at: s?.expires_at ?? null });
    }
    if (m === "POST" && p === "/api/cloud/login") {
      const a = manager(req); requireFeature("cloud_sync", "الاتصال بالسحابة");
      assertCloudConfig(cfg);
      const body = await readBody(req);
      const session = await signInWithPassword(cfg, String(body.email || "").trim(), String(body.password || ""));
      let tenantId = null; let profileId = session.user_id;
      try {
        const prof = await cloudFetch(cfg, session, `/rest/v1/users?select=id,tenant_id&auth_user_id=eq.${encodeURIComponent(session.user_id)}&limit=1`);
        if (Array.isArray(prof) && prof[0]) { tenantId = prof[0].tenant_id || null; profileId = prof[0].id || profileId; }
      } catch {}
      const activatedTenant = activeTenantId(db);
      if (activatedTenant && tenantId && tenantId !== activatedTenant) {
        throw new CloudError("حساب السحابة يخص مستأجرًا مختلفًا عن مفتاح التنشيط", 403);
      }
      session.tenant_id = tenantId || activatedTenant;
      session.user_id = profileId;
      saveSession(db, session);
      logActivity(db, a, "cloud.session.connected", "session", null, { email: session.email });
      return json(res, 200, { ok: true, email: session.email, tenant_id: session.tenant_id });
    }
    if (m === "POST" && p === "/api/cloud/logout") {
      const a = manager(req); requireFeature("cloud_sync", "الاتصال بالسحابة");
      clearSession(db);
      logActivity(db, a, "cloud.session.disconnected", "session", null, {});
      return json(res, 200, { ok: true });
    }

    // ---- catalog / stock (any signed-in user) ----
    if (m === "GET" && p === "/api/catalog/search") {
      actor(req);
      return json(res, 200, { items: searchCatalog(db, url.searchParams.get("q") || "", 50) });
    }
    if (m === "GET" && p === "/api/catalog/barcode") {
      actor(req);
      return json(res, 200, { item: lookupBarcode(db, url.searchParams.get("code") || "") });
    }
    if (m === "GET" && p === "/api/stock") {
      actor(req);
      const warehouseId = url.searchParams.get("warehouse_id") || "";
      const variantId = url.searchParams.get("variant_id") || "";
      const tid = activeTenantId(db);
      return json(res, 200, { on_hand_qty: (tid && warehouseId && variantId) ? localStock(db, tid, warehouseId, variantId) : null });
    }

    // ---- POS operations (any signed-in user; actor recorded in LOG) ----
    if (m === "POST" && p === "/api/sales") {
      const a = actor(req); assertActivationEffective("حفظ الفواتير");
      const body = await readBody(req);
      if (body.idempotency_key !== undefined) {
        const key = String(body.idempotency_key || "").trim().slice(0, 128);
        if (key) body.idempotency_key = key; else delete body.idempotency_key;
      }
      const tenantId = activeTenantId(db);
      if (tenantId && !body.tenant_id) body.tenant_id = tenantId;
      body.shift_id = body.shift_id || q.getMeta(db, "active_shift_id") || null;
      return json(res, 200, { ok: true, ...createLocalSale(db, body, a), actor: { name: a.name, role: a.role }, sync: syncStatus(db) });
    }
    if (m === "POST" && p === "/api/returns") {
      const a = actor(req); assertActivationEffective("تسجيل المرتجعات");
      const body = await readBody(req);
      const tenantId = activeTenantId(db);
      if (tenantId && !body.tenant_id) body.tenant_id = tenantId;
      body.shift_id = body.shift_id || q.getMeta(db, "active_shift_id") || null;
      return json(res, 200, { ok: true, ...createLocalReturn(db, body, a), actor: { name: a.name, role: a.role }, sync: syncStatus(db) });
    }
    if (m === "POST" && p === "/api/shifts/open") {
      const a = actor(req); assertActivationEffective("فتح الورديات");
      const body = await readBody(req);
      const tenantId = activeTenantId(db);
      if (tenantId && !body.tenant_id) body.tenant_id = tenantId;
      return json(res, 200, { ok: true, ...openLocalShift(db, body, a), sync: syncStatus(db) });
    }
    if (m === "POST" && p === "/api/shifts/close") {
      const a = actor(req); assertActivationEffective("إغلاق الورديات");
      const body = await readBody(req);
      return json(res, 200, { ok: true, ...closeLocalShift(db, body, a), sync: syncStatus(db) });
    }

    // ---- web store / PWA (Option B, low-load) ----
    if (m === "GET" && p === "/api/store/orders") {
      manager(req);
      return json(res, 200, { ok: true, items: listLocalWebOrders(db, { limit: 200 }) });
    }
    if (m === "POST" && p === "/api/store/publish-snapshot") {
      const a = manager(req); requireFeature("cloud_sync", "نشر المتجر/التقارير للويب"); assertActivationEffective("نشر المتجر/التقارير للويب"); assertCloudConfig(cfg);
      const r = await publishStoreSnapshot(cfg, db, a);
      return json(res, 200, r);
    }
    if (m === "POST" && p === "/api/store/pull-orders") {
      const a = manager(req); requireFeature("cloud_sync", "سحب طلبات الويب"); assertActivationEffective("سحب طلبات الويب"); assertCloudConfig(cfg);
      const r = await pullWebOrders(cfg, db, a);
      return json(res, 200, { ...r, items: listLocalWebOrders(db, { limit: 50 }) });
    }

    if (m === "POST" && p === "/api/store/orders/process") {
      const a = manager(req); assertActivationEffective("معالجة طلب ويب");
      const body = await readBody(req);
      const r = processWebOrderToLocalSale(db, String(body.order_id || ""), a);
      return json(res, 200, { ...r, items: listLocalWebOrders(db, { limit: 100 }) });
    }

    // ---- reports (local, read-only; manager gets full, cashier gets basic sales/inventory KPIs) ----
    if (m === "GET" && p === "/api/reports/summary") {
      const a = actor(req);
      requireFeature("reports", "عرض التقارير");
      const from = String(url.searchParams.get("from") || "");
      const to = String(url.searchParams.get("to") || "");
      const report = buildReports(db, { from: from || undefined, to: to || undefined });
      if (a.role !== "manager") {
        return json(res, 200, {
          ok: true, range: report.range, currency_code: report.currency_code, generated_at: report.generated_at,
          kpis: {
            gross_sales: report.kpis.gross_sales, sales_count: report.kpis.sales_count, avg_ticket: report.kpis.avg_ticket,
            low_stock_count: report.kpis.low_stock_count, stock_value_sell: report.kpis.stock_value_sell,
          },
          charts: { sales_by_day: report.charts.sales_by_day, top_products: report.charts.top_products },
          tables: { low_stock: report.tables.low_stock, recent_sales: report.tables.recent_sales },
          consistency: { ok: report.consistency.ok },
          limited: true,
        });
      }
      return json(res, 200, report);
    }
    if (m === "GET" && p === "/api/reports/account-ledger") {
      manager(req);
      requireFeature("reports", "عرض دفتر الحساب");
      const from = String(url.searchParams.get("from") || "");
      const to = String(url.searchParams.get("to") || "");
      const ledger = buildAccountLedger(db, String(url.searchParams.get("account_id") || ""), { from: from || undefined, to: to || undefined });
      if (!ledger.ok) throw new CloudError(ledger.error === "account_not_found" ? "الحساب غير موجود" : "معرّف الحساب مطلوب", ledger.error === "account_not_found" ? 404 : 400);
      return json(res, 200, ledger);
    }

    // ---- sync / conflicts (manager only) ----
    if (m === "GET" && p === "/api/sync/status") { manager(req); return json(res, 200, syncStatus(db)); }
    if (m === "GET" && p === "/api/sync/capabilities") {
      manager(req); requireFeature("cloud_sync", "فحص توفر السحابة"); assertActivationEffective("فحص توفر السحابة");
      return json(res, 200, { items: await detectCapabilities(cfg, db, { force: url.searchParams.get("refresh") === "1" }) });
    }
    if (m === "GET" && p === "/api/sync/outbox") { manager(req); return json(res, 200, { items: listOutbox(db) }); }
    if (m === "GET" && p === "/api/conflicts") { manager(req); return json(res, 200, { items: listConflicts(db) }); }
    if (m === "POST" && p === "/api/conflicts/resolve") {
      const a = manager(req);
      const body = await readBody(req);
      return json(res, 200, resolveConflict(db, String(body.id || ""), body.note || null, a));
    }
    if (m === "POST" && p === "/api/sync/pull-catalog") {
      const a = manager(req); requireFeature("cloud_sync", "سحب الكتالوج"); assertActivationEffective("سحب الكتالوج"); assertCloudConfig(cfg);
      const r = await pullCatalog(cfg, db);
      logActivity(db, a, "sync.catalog.pulled", "sync", null, r);
      return json(res, 200, { ok: true, ...r });
    }
    if (m === "POST" && p === "/api/sync/pull-stock") {
      const a = manager(req); requireFeature("cloud_sync", "سحب المخزون"); assertActivationEffective("سحب المخزون"); assertCloudConfig(cfg);
      const body = await readBody(req);
      const r = await pullStock(cfg, db, String(body.warehouse_id || ""));
      logActivity(db, a, "sync.stock.pulled", "sync", null, r);
      return json(res, 200, { ok: true, ...r });
    }
    if (m === "POST" && p === "/api/sync/push") {
      const a = manager(req); requireFeature("cloud_sync", "دفع الأحداث للسحابة"); assertActivationEffective("دفع الأحداث للسحابة"); assertCloudConfig(cfg);
      const r = await pushOutbox(cfg, db);
      logActivity(db, a, "sync.outbox.pushed", "sync", null, { pushed: r.pushed });
      return json(res, 200, { ok: true, ...r, sync: syncStatus(db) });
    }
    if (m === "POST" && p === "/api/sync/run") {
      const a = manager(req); requireFeature("cloud_sync", "المزامنة السحابية"); assertActivationEffective("المزامنة السحابية"); assertCloudConfig(cfg);
      const body = await readBody(req);
      let policy = null;
      if (cfg.licensePolicyUrl) {
        try { policy = await fetchCloudLicensePolicy(); } catch (e) { policy = { error: e.message }; }
        if (policy && policy.applied) logActivity(db, a, "activation.policy.checked", "activation", null, policy);
      }
      let catalog = null, stock = null, pushed = null, caps = null, snapshot = 0;
      try { caps = await detectCapabilities(cfg, db); } catch (e) { caps = { error: e.message }; }
      try {
        snapshot = enqueueLocalSnapshot(db, [
          { moduleId: "accounting.accounts", table: "local_accounts" },
          { moduleId: "crm.contacts", table: "local_crm_contacts" },
          { moduleId: "hr.employees", table: "local_hr_employees" },
          { moduleId: "notifications.templates", table: "local_notification_templates" },
        ], activeTenantId(db));
      } catch {}
      try { catalog = await pullCatalog(cfg, db); } catch (e) { catalog = { error: e.message }; }
      if (body.warehouse_id) { try { stock = await pullStock(cfg, db, String(body.warehouse_id)); } catch (e) { stock = { error: e.message }; } }
      try { pushed = await pushOutbox(cfg, db); } catch (e) { pushed = { error: e.message }; }
      logActivity(db, a, "sync.run", "sync", null, { policy, catalog, stock, snapshot, pushed: pushed?.pushed ?? null });
      return json(res, 200, { ok: true, policy, catalog, stock, snapshot, caps, pushed, sync: syncStatus(db) });
    }
    if (m === "POST" && p === "/api/sync/push-logs") {
      const a = manager(req); requireFeature("cloud_sync", "إرسال سجل العمليات"); assertActivationEffective("إرسال سجل العمليات"); assertCloudConfig(cfg);
      const r = await pushActivityToCloud(cfg, db, { deviceId: cfg.deviceId });
      return json(res, 200, { ok: true, ...r });
    }

    // ---- local-first business modules (no Supabase/Vercel calls) ----
    if (m === "GET" && p === "/api/modules/meta") {
      const a = actor(req);
      const isManager = a.role === "manager";
      const act = activationSummary(db);
      const visible = MODULES.filter((mod) =>
        (isManager || mod.role === "any") && hasFeature(act, FEATURE_BY_GROUP[mod.group]));
      return json(res, 200, {
        role: a.role,
        modules: visible.map((mod) => ({
          id: mod.id, group: mod.group, title: mod.title, role: mod.role,
          editable: !!mod.editable, readOnly: !!mod.readOnly,
          fields: mod.fields || [], columns: mod.columns || [],
        })),
        actions: isManager ? ACTIONS : [],
        options: isManager ? moduleOptions(db) : { warehouse: moduleOptions(db).warehouse, variant: moduleOptions(db).variant },
        summary: dashboardSummary(db),
      });
    }
    if (p.startsWith("/api/modules/")) {
      const seg = p.slice("/api/modules/".length).split("/").filter(Boolean);
      const a = actor(req);
      const isManager = a.role === "manager";
      if (seg[0] === "actions" && m === "POST") {
        if (!isManager) throw new CloudError("هذا الإجراء للمدير فقط", 403);
        const action = ACTIONS.find((x) => x.id === String(seg[1] || ""));
        requireFeature(action ? FEATURE_BY_GROUP[action.group] : undefined, "تنفيذ هذا الإجراء");
        assertActivationEffective("تعديل البيانات المحلية");
        const body = await readBody(req);
        const result = applyModuleAction(db, String(seg[1] || ""), body, a, activeTenantId(db));
        return json(res, 200, result);
      }
      const mod = MODULE_MAP.get(seg[0]);
      if (!mod) return json(res, 404, { error: "وحدة غير معروفة" });
      requireFeature(FEATURE_BY_GROUP[mod.group], "الوحدة المطلوبة");
      if (mod.role === "manager" && !isManager) throw new CloudError("هذه الوحدة للمدير فقط", 403);
      if (m === "GET") {
        const rows = enrichModuleRows(db, mod.id, listModuleRows(db, mod.id));
        return json(res, 200, { items: rows, options: moduleOptions(db), summary: dashboardSummary(db) });
      }
      if (!isManager || mod.writeRole !== "manager" || mod.readOnly) throw new CloudError("لا تملك صلاحية التعديل", 403);
      assertActivationEffective("تعديل البيانات المحلية");
      if (m === "POST") {
        const body = await readBody(req);
        return json(res, 200, { ok: true, item: createModuleRow(db, mod.id, body, a, activeTenantId(db)) });
      }
      if (m === "PATCH" && seg[1]) {
        const body = await readBody(req);
        return json(res, 200, { ok: true, item: updateModuleRow(db, mod.id, decodeURIComponent(seg[1]), body, a) });
      }
    }

    if (p.startsWith("/api/")) return json(res, 404, { error: "Not found" });
    return serveStatic(req, res);
  } catch (e) {
    const status = e instanceof CloudError ? (e.status || 500) : 500;
    return json(res, status, { error: e instanceof Error ? e.message : String(e), details: e?.details });
  }
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => json(res, 500, { error: e.message })); });
server.listen(cfg.port, "127.0.0.1", () => {
  console.log(`[tadber-desktop-local] http://127.0.0.1:${cfg.port} db=${dbPath}`);
});
