import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TENANT = "88888888-8888-4888-8888-888888888888";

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

test("activation is enforced on every business API route and restored by signed command", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-enforce-"));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const port = await freePort();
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
      username: "owner@shop.test", display_name: "المالك", password: "pass1234",
    } });
    assert.equal(mgr.status, 200);
    const token = mgr.data.token;
    assert.equal((await call("/api/setup/state")).data.state, "needs_activation");

    // Setup/auth/activation routes stay reachable, all other API routes are blocked.
    assert.equal((await call("/api/auth/me", { token })).status, 200);
    assert.equal((await call("/api/health")).status, 200);
    for (const [method, p, body] of [
      ["GET", "/api/modules/meta"],
      ["GET", "/api/reports/summary"],
      ["GET", "/api/settings"],
      ["GET", "/api/audit"],
      ["GET", "/api/store/orders"],
      ["POST", "/api/sales", { lines: [], payments: [] }],
      ["POST", "/api/setup/config", { business_type: "general" }],
      ["POST", "/api/setup/extra-users", { skip: true }],
    ]) {
      const res = await call(p, { method, token, body });
      assert.equal(res.status, 403, `${method} ${p}: ${JSON.stringify(res.data)}`);
      assert.match(res.data.error || "", /تنشيط/);
    }

    const kid = crypto.randomUUID();
    const key = sign("TDBR1", { kid, tid: TENANT, plan: "standard", max_users: 5, exp: "2099-12-31" }, privateKey);
    assert.equal((await call("/api/setup/activate", { method: "POST", token, body: { key } })).status, 200);
    assert.equal((await call("/api/setup/state")).data.activation_effective, true);
    assert.equal((await call("/api/modules/meta", { token })).status, 200);
    assert.equal((await call("/api/reports/summary", { token })).status, 200);

    // Revoked key blocks business routes again.
    const rev = sign("TDBR2", { kid, cmd: "revoke", reason: "test" }, privateKey);
    assert.equal((await call("/api/activation/command", { method: "POST", token, body: { command: rev } })).status, 200);
    assert.equal((await call("/api/modules/meta", { token })).status, 403);
    assert.equal((await call("/api/reports/summary", { token })).status, 403);

    // Signed restore re-enables them.
    const restore = sign("TDBR2", { kid, cmd: "restore", reason: "test" }, privateKey);
    assert.equal((await call("/api/activation/command", { method: "POST", token, body: { command: restore } })).status, 200);
    assert.equal((await call("/api/modules/meta", { token })).status, 200);
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(dir, { recursive: true, force: true });
    if (stderr) console.error(stderr);
  }
});
