import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TENANT = "77777777-7777-4777-8777-777777777777";

async function waitForHealth(base, proc, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) throw new Error("server exited: " + proc.exitCode);
    try { const r = await fetch(base + "/api/health"); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("server did not start");
}

test("reset manager during setup returns to step 1 and is blocked after activation", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-reset-"));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const port = 55000 + Math.floor(Math.random() * 4000);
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
  const call = async (p, { method = "GET", token, body } = {}) => {
    const headers = { "Content-Type": "application/json" };
    if (token) headers["x-tadber-session"] = token;
    const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  try {
    await waitForHealth(base, proc);
    const first = await call("/api/setup/manager", { method: "POST", body: {
      username: "olduser", display_name: "forgotten", password: "secret123",
    } });
    assert.equal(first.status, 200);
    assert.equal((await call("/api/setup/state")).data.state, "needs_activation");

    const reset = await call("/api/setup/reset-manager", { method: "POST", body: {} });
    assert.equal(reset.status, 200);
    assert.equal(reset.data.setup.state, "needs_manager");

    const second = await call("/api/setup/manager", { method: "POST", body: {
      username: "newuser", display_name: "الاسم الجديد", password: "pass9876",
    } });
    assert.equal(second.status, 200);
    assert.equal((await call("/api/setup/state")).data.state, "needs_activation");
    assert.equal((await call("/api/auth/login", { method: "POST", body: { username: "olduser", password: "secret123" } })).status, 401);
    assert.equal((await call("/api/auth/login", { method: "POST", body: { username: "newuser", password: "pass9876" } })).status, 200);

    assert.equal((await call("/api/audit", { token: second.data.token })).status, 403);

    const bodyKey = "TDBR1." + Buffer.from(JSON.stringify({
      kid: crypto.randomUUID(), tid: TENANT, plan: "standard", max_users: 5, exp: "2099-12-31",
    })).toString("base64url");
    const key = bodyKey + "." + crypto.sign(null, Buffer.from(bodyKey), privateKey).toString("base64url");
    const act = await call("/api/setup/activate", { method: "POST", token: second.data.token, body: { key } });
    assert.equal(act.status, 200);
    const log = await call("/api/audit", { token: second.data.token });
    assert.ok(log.data.items.some((x) => x.action === "setup.manager.reset" && x.actor_name === "النظام"));
    assert.equal((await call("/api/setup/reset-manager", { method: "POST", body: {} })).status, 403);
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
