import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TENANT = "99999999-9999-4999-8999-999999999999";

async function waitForHealth(base, proc, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) throw new Error("server exited: " + proc.exitCode);
    try { const r = await fetch(base + "/api/health"); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("server did not start");
}

function sign(prefix, payload, privateKey) {
  const body = `${prefix}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
  return `${body}.${crypto.sign(null, Buffer.from(body, "utf8"), privateKey).toString("base64url")}`;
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

test("activation features and max_devices are enforced and updatable by signed command", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-features-"));
  const dbPath = path.join(dir, "pos.sqlite");
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [path.resolve(__dirname, "../src/server.js")], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      TADBER_DESKTOP_PORT: String(port),
      TADBER_DB_PATH: dbPath,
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
    const mgr = await call("/api/setup/manager", { method: "POST", body: {
      username: "owner@shop.test", display_name: "المالك", password: "pass1234",
    } });
    assert.equal(mgr.status, 200);
    const token = mgr.data.token;
    const kid = crypto.randomUUID();
    const key = sign("TDBR1", {
      kid, tid: TENANT, plan: "standard", max_users: 5, max_devices: 1, exp: "2099-12-31",
      features: { cloud_sync: false, reports: false, hr: false, crm: false },
    }, privateKey);
    assert.equal((await call("/api/setup/activate", { method: "POST", token, body: { key } })).status, 200);
    assert.equal((await call("/api/setup/config", { method: "POST", token, body: { business_type: "cosmetics" } })).status, 200);
    assert.equal((await call("/api/setup/extra-users", { method: "POST", token, body: { skip: true } })).status, 200);

    // Disabled features are hidden and blocked server-side, POS/core stays usable.
    const meta = await call("/api/modules/meta", { token });
    assert.equal(meta.status, 200);
    assert.ok(meta.data.modules.some((m) => m.id === "catalog.products"));
    assert.ok(!meta.data.modules.some((m) => m.group === "hr" || m.group === "crm"));
    assert.equal((await call("/api/modules/hr.employees", { token })).status, 403);
    assert.equal((await call("/api/modules/crm.contacts", { token })).status, 403);
    assert.equal((await call("/api/modules/actions/hr.attendance.in", { method: "POST", token, body: {} })).status, 403);
    assert.equal((await call("/api/reports/summary", { token })).status, 403);
    assert.equal((await call("/api/cloud/session", { token })).status, 403);
    assert.equal((await call("/api/sync/capabilities", { token })).status, 403);
    assert.equal((await call("/api/store/publish-snapshot", { method: "POST", token, body: {} })).status, 403);
    assert.equal((await call("/api/audit", { token })).status, 200);
    assert.equal((await call("/api/modules/catalog.products", { token })).status, 200);

    // Signed command enables reports + hr and raises max_devices; cloud stays disabled.
    const upd = sign("TDBR2", {
      kid, cmd: "update", max_devices: 2,
      changes: { max_devices: 2, features: { cloud_sync: false, reports: true, hr: true, crm: false } },
      reason: "enable reports and hr", iat: new Date().toISOString(),
    }, privateKey);
    assert.equal((await call("/api/activation/command", { method: "POST", token, body: { command: upd } })).status, 200);
    assert.equal((await call("/api/reports/summary", { token })).status, 200);
    assert.equal((await call("/api/modules/hr.employees", { token })).status, 200);
    assert.equal((await call("/api/modules/crm.contacts", { token })).status, 403);
    assert.equal((await call("/api/cloud/session", { token })).status, 403);

    // Simulate two other device fingerprints filling the device slots.
    const direct = new DatabaseSync(dbPath);
    direct.prepare("insert into meta(key,value) values('activation_devices_json',?) on conflict(key) do update set value=excluded.value")
      .run(JSON.stringify(["device-A", "device-B"]));
    direct.close();
    const blocked = await call("/api/modules/meta", { token });
    assert.equal(blocked.status, 403);
    assert.match(blocked.data.error, /الحد الأقصى للأجهزة/);

    // Signed command can raise the limit so this device can be registered.
    const upd2 = sign("TDBR2", {
      kid, cmd: "update", changes: { max_devices: 3 }, reason: "add device", iat: new Date().toISOString(),
    }, privateKey);
    assert.equal((await call("/api/activation/command", { method: "POST", token, body: { command: upd2 } })).status, 200);
    assert.equal((await call("/api/modules/meta", { token })).status, 200);
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(dir, { recursive: true, force: true });
    if (stderr) console.error(stderr);
  }
});
