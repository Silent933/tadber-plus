import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { openDb } from "../src/db.js";
import { activateLocal, activationSummary, applySignedCommand, verifySignedPolicy } from "../src/activation.js";
import { bootstrapManager, createLocalUser } from "../src/accounts.js";

function b64url(buf) { return Buffer.from(buf).toString("base64url"); }
function signToken(prefix, payload, privateKeyPem) {
  const body = `${prefix}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.sign(null, Buffer.from(body, "utf8"), crypto.createPrivateKey(privateKeyPem)).toString("base64url");
  return `${body}.${sig}`;
}
function signPolicy(policy, privateKeyPem) {
  const { sig: _ignored, ...unsigned } = policy;
  const body = JSON.stringify(unsigned);
  return { ...unsigned, sig: crypto.sign(null, Buffer.from(body, "utf8"), crypto.createPrivateKey(privateKeyPem)).toString("base64url") };
}

test("signed command can revoke, restore and update activation; policy check works", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-cmd-"));
  const db = openDb(path.join(dir, "t.sqlite"));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
  const pubSpki = publicKey.export({ type: "spki", format: "der" }).toString("base64");

  const tid = "11111111-1111-4111-8111-111111111111";
  // manager first (real setup order), then activation
  bootstrapManager(db, { username: "owner@shop.com", display_name: "المالك", password: "pass1234" });
  const key = signToken("TDBR1", { kid: "22222222-2222-4222-8222-222222222222", tid, plan: "standard", max_users: 2, max_devices: 1, exp: "2028-12-31", name: "shop", iat: new Date().toISOString() }, privatePem);
  const act = activateLocal(db, key, { publicKeySpki: pubSpki });
  assert.equal(act.ok, true);

  // update max_users
  const upd = signToken("TDBR2", { kid: act.payload.kid, cmd: "update", changes: { max_users: 5, plan: "pro" }, reason: "upgrade", iat: new Date().toISOString() }, privatePem);
  const updRes = applySignedCommand(db, upd, { publicKeySpki: pubSpki });
  assert.equal(updRes.ok, true);
  const summary = activationSummary(db);
  assert.equal(summary.max_users, 5);
  assert.equal(summary.plan, "pro");
  assert.equal(summary.effective, true);

  // max_users is enforced by createLocalUser (already has manager? no, but this uses requireActivation true; create one to ensure limit now 5)
  // create 2 users should be allowed (count currently 0)
  createLocalUser(db, { username: "u1@x.com", display_name: "U1", password: "pass123", role: "cashier", requireActivation: true }, tid);
  createLocalUser(db, { username: "u2@x.com", display_name: "U2", password: "pass123", role: "cashier", requireActivation: true }, tid);

  // revoke
  const rev = signToken("TDBR2", { kid: act.payload.kid, cmd: "revoke", reason: "unpaid", iat: new Date().toISOString() }, privatePem);
  const revRes = applySignedCommand(db, rev, { publicKeySpki: pubSpki });
  assert.equal(revRes.ok, true);
  assert.equal(activationSummary(db).revoked, true);
  assert.equal(activationSummary(db).effective, false);

  // restore
  const restore = signToken("TDBR2", { kid: act.payload.kid, cmd: "restore", reason: "paid", iat: new Date().toISOString() }, privatePem);
  const restoreRes = applySignedCommand(db, restore, { publicKeySpki: pubSpki });
  assert.equal(restoreRes.ok, true);
  assert.equal(activationSummary(db).effective, true);

  // wrong key command rejected
  const wrong = signToken("TDBR2", { kid: "33333333-3333-4333-8333-333333333333", cmd: "revoke", iat: new Date().toISOString() }, privatePem);
  const wrongRes = applySignedCommand(db, wrong, { publicKeySpki: pubSpki });
  assert.equal(wrongRes.ok, false);

  // policy verifies
  const policy = signPolicy({ v: 1, iat: new Date().toISOString(), keys: { [act.payload.kid]: { revoked: false, plan: "pro" } } }, privatePem);
  assert.equal(verifySignedPolicy(policy, { publicKeySpki: pubSpki }), true);
  const badPolicy = { ...policy, sig: "bad" };
  assert.equal(verifySignedPolicy(badPolicy, { publicKeySpki: pubSpki }), false);

  db.close();
});
