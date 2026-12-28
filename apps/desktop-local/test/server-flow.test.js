import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TENANT = "33333333-3333-4333-8333-333333333333";
const BRANCH = "44444444-4444-4444-8444-444444444444";
const WAREHOUSE = "55555555-5555-4555-8555-555555555555";

async function waitForHealth(base, proc, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) throw new Error("server exited: " + proc.exitCode);
    try { const r = await fetch(base + "/api/health"); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("server did not start");
}

test("full setup wizard and manager-only LOG over local HTTP", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-http-"));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const port = 45000 + Math.floor(Math.random() * 10000);
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [path.resolve(__dirname, "../src/server.js")], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      TADBER_DESKTOP_PORT: String(port),
      TADBER_DB_PATH: path.join(dir, "pos.sqlite"),
      TADBER_ACTIVATION_PUBLIC_KEY_SPKI: spki,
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
    assert.equal((await call("/api/setup/state")).data.state, "needs_manager");

    const mgr = await call("/api/setup/manager", { method: "POST", body: {
      username: "owner@shop.test", display_name: "عبدالرحمن المدير", password: "pass1234",
    } });
    assert.equal(mgr.status, 200);
    const mgrToken = mgr.data.token;
    assert.equal((await call("/api/setup/state")).data.state, "needs_activation");

    const bodyKey = "TDBR1." + Buffer.from(JSON.stringify({
      kid: crypto.randomUUID(), tid: TENANT, plan: "standard", max_users: 5, exp: "2099-12-31",
    })).toString("base64url");
    const badSig = crypto.sign(null, Buffer.from(bodyKey), privateKey).toString("base64url");
    const badKey = bodyKey + "." + (badSig.startsWith("A") ? "B" : "A") + badSig.slice(1);
    const bad = await call("/api/setup/activate", { method: "POST", token: mgrToken, body: { key: badKey } });
    assert.equal(bad.status, 400);

    const goodKey = bodyKey + "." + crypto.sign(null, Buffer.from(bodyKey), privateKey).toString("base64url");
    const act = await call("/api/setup/activate", { method: "POST", token: mgrToken, body: { key: goodKey } });
    assert.equal(act.status, 200);
    assert.equal((await call("/api/setup/state")).data.state, "needs_config");

    const cfg = await call("/api/setup/config", { method: "POST", token: mgrToken, body: {
      business_type: "cosmetics", country: "SY", currency_code: "SYP", branch_id: BRANCH, warehouse_id: WAREHOUSE,
      tax_enabled: false, payment_methods: ["cash", "sham_cash"],
    } });
    assert.equal(cfg.status, 200, JSON.stringify(cfg.data));
    assert.equal(cfg.data.config.tax_enabled, false);
    assert.equal((await call("/api/setup/state")).data.state, "needs_extra_users");

    const extra = await call("/api/setup/extra-users", { method: "POST", token: mgrToken, body: { users: [
      { username: "cash1", display_name: "أحمد الكاشير", password: "pass1234", role: "cashier" },
    ] } });
    assert.equal(extra.status, 200);
    assert.equal((await call("/api/setup/state")).data.state, "ready");

    const cash = await call("/api/auth/login", { method: "POST", body: { username: "cash1", password: "pass1234" } });
    assert.equal(cash.status, 200);
    const cashToken = cash.data.token;

    const sale = await call("/api/sales", { method: "POST", token: cashToken, body: {
      lines: [{ variant_id: "66666666-6666-4666-8666-666666666666", qty: 1, unit_price: 10 }],
      payments: [{ method_name: "cash", amount: 10 }],
    } });
    assert.equal(sale.status, 200);
    assert.equal(sale.data.actor.name, "أحمد الكاشير");

    // Cashier cannot read LOG or manage users/settings/sync
    assert.equal((await call("/api/audit", { token: cashToken })).status, 403);
    assert.equal((await call("/api/audit/export", { token: cashToken })).status, 403);
    assert.equal((await call("/api/users", { token: cashToken })).status, 403);
    assert.equal((await call("/api/settings", { method: "POST", token: cashToken, body: { currency_code: "USD" } })).status, 403);
    assert.equal((await call("/api/sync/status", { token: cashToken })).status, 403);

    // Manager sees LOG with actor name for sale, setup, activation, login
    const audit = await call("/api/audit", { token: mgrToken });
    assert.equal(audit.status, 200);
    const actions = audit.data.items.map((x) => x.action);
    assert.ok(actions.includes("pos.sale.created"));
    assert.ok(actions.includes("setup.activated"));
    const saleLog = audit.data.items.find((x) => x.action === "pos.sale.created");
    assert.equal(saleLog.actor_name, "أحمد الكاشير");
    assert.equal(saleLog.actor_role, "cashier");
    const csv = await fetch(base + "/api/audit/export", { headers: { "x-tadber-session": mgrToken } });
    assert.equal(csv.status, 200);
    assert.ok((await csv.text()).includes("أحمد الكاشير"));
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(dir, { recursive: true, force: true });
    if (stderr) console.error(stderr);
  }
});
