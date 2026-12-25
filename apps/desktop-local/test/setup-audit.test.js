import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "../src/db.js";
import { verifyActivationKey, activateLocal } from "../src/activation.js";
import { hashPassword, verifyPassword, bootstrapManager, createLocalUser, localLogin, requireManager, setupState } from "../src/accounts.js";
import { logActivity, listActivity, pushActivityToCloud } from "../src/audit.js";
import http from "node:http";
import { CloudError } from "../src/cloud.js";

function tmpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-setup-"));
  return { dir, db: openDb(path.join(dir, "pos.sqlite")) };
}
function keypair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  return { privateKey, spki: publicKey.export({ type: "spki", format: "der" }).toString("base64") };
}
function makeKey(payload, privateKey) {
  const body = "TDBR1." + Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.sign(null, Buffer.from(body, "utf8"), privateKey);
  return `${body}.${sig.toString("base64url")}`;
}
const TENANT = "11111111-1111-4111-8111-111111111111";

test("activation key signature, tamper and expiry checks", () => {
  const { privateKey, spki } = keypair();
  const payload = { kid: crypto.randomUUID(), tid: TENANT, plan: "standard", max_users: 5, exp: "2099-12-31" };
  const key = makeKey(payload, privateKey);
  const opts = { publicKeySpki: spki };
  assert.equal(verifyActivationKey(key, opts).ok, true);
  assert.equal(verifyActivationKey(key + "X", opts).ok, false);
  assert.equal(verifyActivationKey(key, { ...opts, now: new Date("2100-01-01") }).ok, false);
  const other = keypair();
  assert.equal(verifyActivationKey(key, { publicKeySpki: other.spki }).ok, false);
});

test("setup flow: manager, activation, config gating and max users", () => {
  const { db } = tmpDb();
  assert.equal(setupState(db).state, "needs_manager");
  const manager = bootstrapManager(db, { username: "boss@example.com", display_name: "عبدالرحمن", password: "secret123" });
  const login = localLogin(db, "BOSS@example.com", "secret123");
  assert.equal(login.user.id, manager.id);
  assert.equal(setupState(db).state, "needs_activation");
  assert.throws(() => createLocalUser(db, { username: "cashier1", display_name: "أحمد", password: "secret123" }), CloudError);

  const { privateKey, spki } = keypair();
  const key = makeKey({ kid: crypto.randomUUID(), tid: TENANT, plan: "standard", max_users: 2, exp: null }, privateKey);
  const act = activateLocal(db, key, { publicKeySpki: spki });
  assert.equal(act.ok, true);
  assert.equal(setupState(db).state, "needs_config");
  assert.equal(activateLocal(db, makeKey({ kid: crypto.randomUUID(), tid: "22222222-2222-4222-8222-222222222222", plan: "x", max_users: 1, exp: null }, privateKey), { publicKeySpki: spki }).ok, false);

  createLocalUser(db, { username: "cashier1", display_name: "أحمد", password: "secret123" }, TENANT);
  assert.throws(() => createLocalUser(db, { username: "cashier2", display_name: "سارة", password: "secret123" }, TENANT), /حد أقصى/);

  assert.equal(requireManager(db, login.token).role, "manager");
  const cashierLogin = localLogin(db, "cashier1", "secret123");
  assert.throws(() => requireManager(db, cashierLogin.token), /المدراء فقط/);
});

test("password hashing and activity log records actor name", () => {
  const { db } = tmpDb();
  const hash = hashPassword("my-password");
  assert.equal(verifyPassword("my-password", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);
  const actor = { id: "usr_1", name: "عبدالرحمن", role: "manager", tenant_id: TENANT };
  logActivity(db, actor, "pos.sale.created", "local_sales", "sale_1", { total: 12.5 });
  const items = listActivity(db);
  assert.equal(items.length, 1);
  assert.equal(items[0].actor_name, "عبدالرحمن");
  assert.equal(items[0].actor_role, "manager");
  assert.equal(items[0].action, "pos.sale.created");
  const filtered = listActivity(db, { actor: "عبد" });
  assert.equal(filtered.length, 1);
  assert.equal(listActivity(db, { actor: "أحمد" }).length, 0);
});

test("cloud audit push attributes local actor via reason/device_info, not manager cloud id", async () => {
  const { db } = tmpDb();
  db.prepare(`update session set access_token='fake-jwt', expires_at=?, user_id=?, tenant_id=? where id=1`)
    .run(Math.floor(Date.now() / 1000) + 3600, "99999999-9999-4999-8999-999999999999", TENANT);
  logActivity(db, { id: "usr_cashier", name: "أحمد الكاشير", role: "cashier", tenant_id: TENANT },
    "pos.sale.created", "local_sales", "sale_1", { total: 10 });

  const posted = [];
  const stub = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      posted.push(JSON.parse(raw || "{}"));
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  try {
    const cfg = { supabaseUrl: `http://127.0.0.1:${stub.address().port}`, supabaseAnonKey: "anon-test" };
    const result = await pushActivityToCloud(cfg, db, { deviceId: "pos-1" });
    assert.equal(result.pushed, 1);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].actor_user_id, null);
    assert.equal(posted[0].reason, "أحمد الكاشير (cashier)");
    assert.equal(posted[0].device_info.actor_name, "أحمد الكاشير");
    assert.equal(posted[0].tenant_id, TENANT);
  } finally {
    await new Promise((r) => stub.close(r));
  }
});
