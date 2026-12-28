import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TENANT = "88888888-8888-4888-8888-888888888888";
const ANON = "local-test-anon-key";

// Minimal in-memory mock of the Supabase REST/Auth contract used by the Option B flow.
// Mirrors supabase/migrations_drafts/202612270001_p3_store_lowload_draft.sql.
function createMockSupabase() {
  const state = { catalog: new Map(), reports: new Map(), orders: new Map(), orderLines: new Map(), idempotency: new Map() };
  const now = () => new Date().toISOString();
  const json = (res, status, body) => {
    const payload = body === undefined ? "" : JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
    res.end(payload);
  };
  const bodyOf = async (req) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    return text ? JSON.parse(text) : {};
  };
  const fail = (res, status, message) => json(res, status, { message });

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    const p = u.pathname;
    const m = req.method;
    if (req.headers.apikey !== ANON) return fail(res, 401, "invalid apikey");
    if (m !== "POST" || !p.startsWith("/auth/")) {
      if (!String(req.headers.authorization || "").startsWith("Bearer ")) return fail(res, 401, "missing bearer");
    }
    try {
      if (m === "POST" && p === "/auth/v1/token") {
        return json(res, 200, { access_token: "mock-access-token", refresh_token: "mock-refresh-token", expires_in: 3600, user_id: "auth-manager-1" });
      }
      if (m === "GET" && p === "/rest/v1/users") return json(res, 200, []);

      if (m === "POST" && p === "/rest/v1/store_catalog_snapshot") {
        const rows = await bodyOf(req);
        for (const r of (Array.isArray(rows) ? rows : [rows])) {
          const prev = state.catalog.get(r.id) || {};
          state.catalog.set(r.id, { ...prev, ...r, is_active: true, available_qty: Number(r.available_qty || 0) });
        }
        return json(res, 201, null);
      }
      if (m === "GET" && p === "/rest/v1/store_catalog_snapshot") {
        let rows = [...state.catalog.values()];
        if (u.searchParams.get("is_active") === "eq.true") rows = rows.filter((r) => r.is_active);
        const barcode = u.searchParams.get("barcode");
        if (barcode) {
          const eq = barcode.replace(/^eq\./, "");
          rows = rows.filter((r) => r.barcode === eq);
        }
        return json(res, 200, rows);
      }
      if (m === "POST" && p === "/rest/v1/store_reports_snapshot") {
        const row = await bodyOf(req);
        state.reports.set(row.id || "default", row);
        return json(res, 201, null);
      }
      if (m === "GET" && p === "/rest/v1/store_reports_snapshot") return json(res, 200, [...state.reports.values()]);

      if (m === "POST" && p === "/rest/v1/rpc/store_create_order") {
        const pld = await bodyOf(req);
        const lines = Array.isArray(p_lines(pld)) ? p_lines(pld) : [];
        if (!pld.p_customer_name || !pld.p_customer_phone) return fail(res, 400, "customer_required");
        if (!lines.length) return fail(res, 400, "empty_cart");
        if (pld.p_idempotency_key && state.idempotency.has(pld.p_idempotency_key)) {
          const o = state.orders.get(state.idempotency.get(pld.p_idempotency_key));
          return json(res, 200, { id: o.id, status: o.status, total: o.total, currency_code: o.currency_code, duplicate: true });
        }
        // Atomic check: do not mutate state if any line is missing or out of stock.
        const found = [];
        for (const l of lines) {
          const item = [...state.catalog.values()].find((c) =>
            c.is_active && ((l.variant_id && c.id === l.variant_id) || (l.barcode && c.barcode === l.barcode) || (l.sku && c.sku === l.sku)));
          if (!item) return fail(res, 400, `not_found:${l.variant_id || l.barcode || l.sku || "item"}`);
          if (Number(item.available_qty || 0) < Number(l.qty || 0)) return fail(res, 409, `out_of_stock:${item.name}`);
          found.push({ item, qty: Number(l.qty) });
        }
        const id = crypto.randomUUID();
        const created = now();
        const outLines = [];
        let total = 0;
        for (const { item, qty } of found) {
          item.available_qty -= qty;
          item.updated_at = now();
          const lineTotal = Math.round(qty * Number(item.price || 0) * 100) / 100;
          total += lineTotal;
          outLines.push({
            id: crypto.randomUUID(), order_id: id, variant_id: item.id, sku: item.sku, barcode: item.barcode,
            name: item.name, qty, unit_price: item.price, line_total: lineTotal,
          });
        }
        const order = {
          id, tenant_id: TENANT, source: pld.p_source || "web_pwa", status: "new",
          customer_name: pld.p_customer_name, customer_phone: pld.p_customer_phone,
          customer_address: pld.p_customer_address || null, note: pld.p_note || null,
          currency_code: pld.p_currency_code || "SYP", total: Math.round(total * 100) / 100,
          idempotency_key: pld.p_idempotency_key || null, created_at: created,
        };
        state.orders.set(id, order);
        state.orderLines.set(id, outLines);
        if (order.idempotency_key) state.idempotency.set(order.idempotency_key, id);
        return json(res, 201, { id, status: "new", total: order.total, currency_code: order.currency_code, created_at: created });
      }
      if (m === "GET" && p === "/rest/v1/store_orders") {
        let rows = [...state.orders.values()];
        const st = u.searchParams.get("status");
        if (st && st.startsWith("eq.")) rows = rows.filter((r) => r.status === st.slice(3));
        return json(res, 200, rows);
      }
      if (m === "PATCH" && p === "/rest/v1/store_orders") {
        const eq = (u.searchParams.get("id") || "").replace(/^eq\./, "");
        const patch = await bodyOf(req);
        const o = state.orders.get(eq);
        if (o) Object.assign(o, patch);
        return json(res, 204, null);
      }
      if (m === "GET" && p === "/rest/v1/store_order_lines") {
        const eq = (u.searchParams.get("order_id") || "").replace(/^eq\./, "");
        return json(res, 200, state.orderLines.get(eq) || []);
      }
      if (m === "GET" && p === "/rest/v1/store_orders_public") {
        return json(res, 200, [...state.orders.values()].map(({ id, status, total, currency_code, created_at }) => ({ id, status, total, currency_code, created_at })));
      }
      return fail(res, 404, "not_found");
    } catch (e) {
      return fail(res, 500, String(e.message || e));
    }
  });
  return { server, state };
}
function p_lines(pld) { return pld.p_lines; }
async function listen(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

async function waitForHealth(base, proc) {
  for (let i = 0; i < 80; i++) {
    if (proc.exitCode !== null) throw new Error("server exited " + proc.exitCode);
    try { const r = await fetch(base + "/api/health"); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("desktop server did not start");
}

function sign(prefix, payload, privateKey) {
  const body = `${prefix}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
  return `${body}.${crypto.sign(null, Buffer.from(body, "utf8"), privateKey).toString("base64url")}`;
}

test("Option B end-to-end: publish snapshot, reject out-of-stock, pull and process web order", { timeout: 40000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-webstore-"));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const mock = createMockSupabase();
  const mockPort = await listen(mock.server);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [path.resolve(__dirname, "../src/server.js")], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      TADBER_DESKTOP_PORT: String(port),
      TADBER_DB_PATH: path.join(dir, "pos.sqlite"),
      TADBER_ACTIVATION_PUBLIC_KEY_SPKI: spki,
      SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
      SUPABASE_ANON_KEY: ANON,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  proc.stderr.on("data", (d) => { stderr += d.toString(); });
  const call = async (p, { method = "GET", token, body } = {}) => {
    const headers = { "Content-Type": "application/json" };
    if (token) headers["x-tadber-session"] = token;
    const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };

  try {
    await waitForHealth(base, proc);
    const mgr = await call("/api/setup/manager", { method: "POST", body: {
      username: "owner", display_name: "المالك", password: "pass1234",
    } });
    assert.equal(mgr.status, 200);
    const token = mgr.data.token;
    const kid = crypto.randomUUID();
    const key = sign("TDBR1", {
      kid, tid: TENANT, plan: "standard", max_users: 10, max_devices: 2, exp: "2099-12-31",
      features: { cloud_sync: true, reports: true, hr: false, crm: false },
    }, privateKey);
    assert.equal((await call("/api/setup/activate", { method: "POST", token, body: { key } })).status, 200);
    // FX product + opening stock.
    assert.equal((await call("/api/exchange-rates", { method: "POST", token, body: { from_currency: "USD", to_currency: "SYP", rate: 14000 } })).status, 200);
    const wh = await call("/api/modules/inventory.warehouses", { method: "POST", token, body: { name: "المستودع الرئيسي", is_default: 1, is_active: 1 } });
    assert.equal(wh.status, 200);
    const whId = wh.data.item.id;
    assert.equal((await call("/api/setup/config", { method: "POST", token, body: { business_type: "cosmetics", country: "SY", currency_code: "SYP", tax_enabled: false, warehouse_id: whId } })).status, 200);
    assert.equal((await call("/api/setup/extra-users", { method: "POST", token, body: { skip: true } })).status, 200);
    assert.equal((await call("/api/cloud/login", { method: "POST", token, body: { email: "manager@shop.test", password: "cloudpass" } })).status, 200);

    const prod = await call("/api/modules/catalog.products", { method: "POST", token, body: {
      name: "شامبو FX", sku: "SH-1", barcode: "123456", cost: 2, is_active: 1,
      pricing_mode: "fx", fx_price: 1, fx_currency: "USD", rounding_rule: "nearest_100",
    } });
    assert.equal(prod.status, 200);
    const variantId = prod.data.item.id;
    assert.equal((await call("/api/modules/actions/inventory.opening", { method: "POST", token, body: {
      warehouse_id: whId, variant_id: variantId, qty: 3,
    } })).status, 200);

    // Publish catalog + reports snapshot (low-load manual push).
    const pub = await call("/api/store/publish-snapshot", { method: "POST", token, body: {} });
    assert.equal(pub.status, 200, JSON.stringify(pub.data));
    assert.equal(pub.data.published, 1);
    assert.equal(pub.data.report_published, true);
    assert.equal(mock.state.catalog.size, 1);
    const snap = [...mock.state.catalog.values()][0];
    assert.equal(snap.price, 14000);
    assert.equal(snap.available_qty, 3);
    assert.equal([...mock.state.reports.values()][0].payload_json.consistency.ok, true);

    // Web checkout (same contract as /api/store/orders RPC).
    const rpc = async (body) => {
      const r = await fetch(`http://127.0.0.1:${mockPort}/rest/v1/rpc/store_create_order`, {
        method: "POST", headers: { "Content-Type": "application/json", apikey: ANON, Authorization: `Bearer ${ANON}` },
        body: JSON.stringify(body),
      });
      return { status: r.status, data: await r.json().catch(() => ({})) };
    };
    const bad = await rpc({ p_source: "web_pwa", p_customer_name: "عميل", p_customer_phone: "099999", p_currency_code: "SYP",
      p_idempotency_key: "too-many", p_lines: [{ barcode: "123456", qty: 5 }] });
    assert.equal(bad.status, 409);
    assert.match(bad.data.message, /out_of_stock/);
    assert.equal([...mock.state.catalog.values()][0].available_qty, 3);

    const orderRes = await rpc({ p_source: "web_pwa", p_customer_name: "عميل", p_customer_phone: "099999", p_currency_code: "SYP",
      p_idempotency_key: "web-order-1", p_lines: [{ barcode: "123456", qty: 2 }] });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.data.total, 28000);
    assert.equal([...mock.state.catalog.values()][0].available_qty, 1);

    // Pull into desktop app.
    const pulled = await call("/api/store/pull-orders", { method: "POST", token, body: {} });
    assert.equal(pulled.status, 200, JSON.stringify(pulled.data));
    assert.equal(pulled.data.imported, 1);
    assert.equal(pulled.data.items[0].lines.length, 1);
    assert.equal([...mock.state.orders.values()][0].status, "pulled");

    // Process into local sale (idempotent), reflected in reports and stock.
    const orderId = orderRes.data.id;
    const processed = await call("/api/store/orders/process", { method: "POST", token, body: { order_id: orderId } });
    assert.equal(processed.status, 200, JSON.stringify(processed.data));
    assert.equal(processed.data.items[0].status, "processed");
    const dup = await call("/api/store/orders/process", { method: "POST", token, body: { order_id: orderId } });
    assert.equal(dup.data.duplicate, true);

    const report = await call("/api/reports/summary", { token });
    assert.equal(report.data.kpis.gross_sales, 28000);
    assert.equal(report.data.consistency.ok, true);
    const stock = await call("/api/modules/inventory.stock", { token });
    assert.equal(stock.data.items[0].on_hand_qty, 1);
    const audit = await call("/api/audit", { token });
    for (const action of ["store.snapshot.published", "store.orders.pulled", "store.order.processed"]) {
      assert.ok(audit.data.items.some((x) => x.action === action), `missing log: ${action}`);
    }
  } finally {
    proc.kill("SIGTERM");
    mock.server.close();
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(dir, { recursive: true, force: true });
    if (stderr) console.error(stderr);
  }
});
