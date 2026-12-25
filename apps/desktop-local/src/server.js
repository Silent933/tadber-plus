import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getConfig, assertCloudConfig } from "./config.js";
import { openDb, q } from "./db.js";
import { signInWithPassword, CloudError, cloudFetch } from "./cloud.js";
import {
  getSession, saveSession, clearSession, requireSession, searchCatalog, lookupBarcode, localStock,
  createLocalSale, createLocalReturn, openLocalShift, closeLocalShift,
  syncStatus, pullCatalog, pullStock, pushOutbox, listOutbox, listConflicts, resolveConflict
} from "./sync.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = getConfig();
const dbPath = process.env.TADBER_DB_PATH || path.join(process.cwd(), ".tadber", "pos-local.sqlite");
const db = openDb(dbPath);
const posDir = path.resolve(__dirname, "../../desktop-pos/public");

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "http://127.0.0.1" });
  res.end(data);
}
async function readBody(req) {
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8"); if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new CloudError("Invalid JSON body", 400); }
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

async function handle(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const m = req.method || "GET";
  try {
    if (m === "GET" && url.pathname === "/api/health") return json(res, 200, { ok: true, dbPath, cloudConfigured: !!(cfg.supabaseUrl && cfg.supabaseAnonKey) });
    if (m === "GET" && url.pathname === "/api/session") {
      const s = getSession(db);
      return json(res, 200, { signedIn: !!s?.access_token, email: s?.email ?? null, tenant_id: s?.tenant_id ?? null, user_id: s?.user_id ?? null, expires_at: s?.expires_at ?? null });
    }
    if (m === "POST" && url.pathname === "/api/login") {
      assertCloudConfig(cfg);
      const body = await readBody(req);
      const session = await signInWithPassword(cfg, String(body.email || "").trim(), String(body.password || ""));
      let tenantId = null; let profileId = session.user_id;
      try {
        const prof = await cloudFetch(cfg, session, `/rest/v1/users?select=id,tenant_id&auth_user_id=eq.${encodeURIComponent(session.user_id)}&limit=1`);
        if (Array.isArray(prof) && prof[0]) { tenantId = prof[0].tenant_id || null; profileId = prof[0].id || profileId; }
      } catch { /* ignore */ }
      session.tenant_id = tenantId; session.user_id = profileId;
      saveSession(db, session);
      return json(res, 200, { ok: true, email: session.email, tenant_id: tenantId });
    }
    if (m === "POST" && url.pathname === "/api/logout") { clearSession(db); return json(res, 200, { ok: true }); }

    if (m === "GET" && url.pathname === "/api/catalog/search") return json(res, 200, { items: searchCatalog(db, url.searchParams.get("q") || "", 50) });
    if (m === "GET" && url.pathname === "/api/catalog/barcode") return json(res, 200, { item: lookupBarcode(db, url.searchParams.get("code") || "") });
    if (m === "GET" && url.pathname === "/api/stock") {
      const s = getSession(db); const warehouseId = url.searchParams.get("warehouse_id") || ""; const variantId = url.searchParams.get("variant_id") || "";
      return json(res, 200, { on_hand_qty: (s?.tenant_id && warehouseId && variantId) ? localStock(db, s.tenant_id, warehouseId, variantId) : null });
    }

    if (m === "POST" && url.pathname === "/api/sales") {
      const body = await readBody(req); const s = getSession(db);
      if (s?.tenant_id && !body.tenant_id) body.tenant_id = s.tenant_id;
      body.shift_id = body.shift_id || q.getMeta(db, "active_shift_id") || null;
      return json(res, 200, { ok: true, ...createLocalSale(db, body), sync: syncStatus(db) });
    }
    if (m === "POST" && url.pathname === "/api/returns") {
      const body = await readBody(req); const s = getSession(db);
      if (s?.tenant_id && !body.tenant_id) body.tenant_id = s.tenant_id;
      body.shift_id = body.shift_id || q.getMeta(db, "active_shift_id") || null;
      return json(res, 200, { ok: true, ...createLocalReturn(db, body), sync: syncStatus(db) });
    }
    if (m === "POST" && url.pathname === "/api/shifts/open") {
      const body = await readBody(req); const s = getSession(db); if (s?.tenant_id && !body.tenant_id) body.tenant_id = s.tenant_id;
      return json(res, 200, { ok: true, ...openLocalShift(db, body), sync: syncStatus(db) });
    }
    if (m === "POST" && url.pathname === "/api/shifts/close") {
      const body = await readBody(req); const s = getSession(db); if (s?.tenant_id && !body.tenant_id) body.tenant_id = s.tenant_id;
      return json(res, 200, { ok: true, ...closeLocalShift(db, body), sync: syncStatus(db) });
    }

    if (m === "GET" && url.pathname === "/api/sync/status") return json(res, 200, syncStatus(db));
    if (m === "GET" && url.pathname === "/api/sync/outbox") return json(res, 200, { items: listOutbox(db) });
    if (m === "GET" && url.pathname === "/api/conflicts") return json(res, 200, { items: listConflicts(db) });
    if (m === "POST" && url.pathname === "/api/conflicts/resolve") {
      const body = await readBody(req); return json(res, 200, resolveConflict(db, String(body.id || ""), body.note || null));
    }

    if (m === "POST" && url.pathname === "/api/sync/pull-catalog") { assertCloudConfig(cfg); requireSession(db); return json(res, 200, { ok: true, ...(await pullCatalog(cfg, db)) }); }
    if (m === "POST" && url.pathname === "/api/sync/pull-stock") { assertCloudConfig(cfg); requireSession(db); const body = await readBody(req); return json(res, 200, { ok: true, ...(await pullStock(cfg, db, String(body.warehouse_id || ""))) }); }
    if (m === "POST" && url.pathname === "/api/sync/push") { assertCloudConfig(cfg); requireSession(db); return json(res, 200, { ok: true, ...(await pushOutbox(cfg, db)), sync: syncStatus(db) }); }
    if (m === "POST" && url.pathname === "/api/sync/run") {
      assertCloudConfig(cfg); requireSession(db); const body = await readBody(req);
      let catalog = null, stock = null;
      try { catalog = await pullCatalog(cfg, db); } catch (e) { catalog = { error: e.message }; }
      if (body.warehouse_id) { try { stock = await pullStock(cfg, db, String(body.warehouse_id)); } catch (e) { stock = { error: e.message }; } }
      const pushed = await pushOutbox(cfg, db).catch((e) => ({ error: e.message }));
      return json(res, 200, { ok: true, catalog, stock, pushed, sync: syncStatus(db) });
    }

    if (m === "GET" && url.pathname === "/api/settings") {
      return json(res, 200, { warehouse_id: q.getMeta(db, "warehouse_id"), branch_id: q.getMeta(db, "branch_id"), terminal_id: q.getMeta(db, "terminal_id"), currency_code: q.getMeta(db, "currency_code") || "USD" });
    }
    if (m === "POST" && url.pathname === "/api/settings") {
      const body = await readBody(req);
      for (const k of ["warehouse_id", "branch_id", "terminal_id", "currency_code"]) if (body[k] !== undefined) q.setMeta(db, k, String(body[k] || ""));
      return json(res, 200, { ok: true });
    }

    if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "Not found" });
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
