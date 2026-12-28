import crypto from "node:crypto";
import os from "node:os";
import { ACTIVATION_PUBLIC_KEY_SPKI } from "./activation-public-key.js";

const KEY_PREFIX = "TDBR1";
const CMD_PREFIX = "TDBR2";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_CHANGES = ["plan", "max_users", "max_devices", "exp", "features", "name"];

function publicKey(spki) {
  return crypto.createPublicKey({ key: Buffer.from(spki, "base64"), format: "der", type: "spki" });
}
function publicSpki(opts = {}) {
  return opts.publicKeySpki || process.env.TADBER_ACTIVATION_PUBLIC_KEY_SPKI || ACTIVATION_PUBLIC_KEY_SPKI;
}
function verifyBody(body, sigText, spki) {
  try { return crypto.verify(null, Buffer.from(body, "utf8"), publicKey(spki), Buffer.from(sigText, "base64url")); }
  catch { return false; }
}
function fingerprint(text) {
  return crypto.createHash("sha256").update(String(text).trim()).digest("hex").slice(0, 16);
}
function isExpired(exp, now) {
  return exp && new Date(exp + "T23:59:59Z").getTime() < now.getTime();
}
function sanitizeChanges(changes) {
  if (!changes || typeof changes !== "object") return {};
  const out = {};
  for (const k of ALLOWED_CHANGES) {
    if (changes[k] === undefined) continue;
    if (k === "plan" || k === "name") {
      if (typeof changes[k] !== "string") continue;
      out[k] = changes[k].trim().slice(0, k === "name" ? 120 : 40);
    } else if (k === "exp") {
      out[k] = changes[k] === null ? null : String(changes[k]).slice(0, 10);
    } else if (k === "max_users" || k === "max_devices") {
      const n = Number(changes[k]);
      if (!Number.isInteger(n) || n < 1 || n > 10000) continue;
      out[k] = n;
    } else if (k === "features") {
      if (typeof changes[k] !== "object" || Array.isArray(changes[k])) continue;
      const f = {};
      for (const [fk, fv] of Object.entries(changes[k])) {
        if (/^[a-z0-9_]{1,32}$/.test(fk)) f[fk] = !!fv;
      }
      out[k] = f;
    }
  }
  return out;
}

export function verifyActivationKey(key, opts = {}) {
  const now = opts.now || new Date();
  const parts = String(key || "").trim().split(".");
  if (parts.length !== 3 || parts[0] !== KEY_PREFIX) {
    return { ok: false, error: "صيغة مفتاح التنشيط غير صحيحة" };
  }
  const body = `${parts[0]}.${parts[1]}`;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); }
  catch { return { ok: false, error: "مفتاح التنشيط تالف" }; }
  if (!verifyBody(body, parts[2], publicSpki(opts))) {
    return { ok: false, error: "مفتاح التنشيط غير موقّع من قِبل تَدبير أو مُعدَّل" };
  }
  if (!payload?.kid || !UUID_RE.test(String(payload.tid || ""))) {
    return { ok: false, error: "بيانات مفتاح التنشيط ناقصة" };
  }
  if (isExpired(payload.exp, now)) {
    return { ok: false, error: "انتهت صلاحية مفتاح التنشيط" };
  }
  return { ok: true, payload };
}

export function activationSummary(db, { now = new Date() } = {}) {
  const row = db.prepare("select * from activation where id=1").get();
  if (!row?.key_payload_json) return null;
  try {
    const payload = JSON.parse(row.key_payload_json);
    const revoked = db.prepare("select 1 from revoked_activation_keys where kid=? or key_fingerprint=?").get(payload.kid, row.key_fingerprint);
    return {
      ...payload,
      activated_at: row.activated_at,
      key_fingerprint: row.key_fingerprint,
      expired: !!isExpired(payload.exp, now),
      revoked: !!revoked,
      effective: !revoked && !isExpired(payload.exp, now),
    };
  } catch { return null; }
}

// Keys issued without a features claim keep full access (backward compatibility).
// When features are present, each feature is off unless explicitly true.
export function hasFeature(activation, name) {
  if (!name) return true;
  const f = activation?.features;
  if (!f || typeof f !== "object") return true;
  return f[name] === true;
}

export function deviceFingerprint() {
  const who = `${os.hostname()}|${os.userInfo().username}`;
  return crypto.createHash("sha256").update(who).digest("hex").slice(0, 32);
}

// Local enforcement of max_devices: register this device fingerprint in meta,
// and block if the activation's device slot limit is already full.
export function checkDeviceLimit(db, activation) {
  const limit = Number(activation?.max_devices);
  if (!Number.isInteger(limit) || limit < 1) return { ok: true };
  const fp = deviceFingerprint();
  let devices = [];
  try { devices = JSON.parse(qGetMeta(db, "activation_devices_json") || "[]"); } catch {}
  if (!Array.isArray(devices)) devices = [];
  if (devices.includes(fp)) return { ok: true, device_count: devices.length, limit };
  if (devices.length >= limit) {
    return { ok: false, error: `تم بلوغ الحد الأقصى للأجهزة (${limit}) لهذا المفتاح. لا يمكن استخدام التطبيق على جهاز إضافي قبل تحديث الترخيص.`, device_count: devices.length, limit };
  }
  devices.push(fp);
  qSetMeta(db, "activation_devices_json", JSON.stringify(devices));
  return { ok: true, registered: true, device_count: devices.length, limit };
}

export function activateLocal(db, key, { now = new Date(), ...verifyOpts } = {}) {
  const check = verifyActivationKey(key, { now, ...verifyOpts });
  if (!check.ok) return check;
  const p = check.payload;
  const fp = fingerprint(key);
  const revoked = db.prepare("select 1 from revoked_activation_keys where kid=? or key_fingerprint=?").get(p.kid, fp);
  if (revoked) return { ok: false, error: "تم إبطال مفتاح التنشيط هذا" };
  const existing = db.prepare("select * from activation where id=1").get();
  if (existing?.key_payload_json) {
    const cur = JSON.parse(existing.key_payload_json);
    if (cur.tid !== p.tid) return { ok: false, error: "مفتاح التنشيط يخص مستأجرًا آخر غير المفعّل على هذا الجهاز" };
  }
  db.prepare(`insert into activation(id,tenant_id,kid,key_fingerprint,key_payload_json,activated_at)
    values(1,?,?,?,?,?) on conflict(id) do update set tenant_id=excluded.tenant_id, kid=excluded.kid,
    key_fingerprint=excluded.key_fingerprint, key_payload_json=excluded.key_payload_json, activated_at=excluded.activated_at`)
    .run(p.tid, p.kid, fp, JSON.stringify(p), now.toISOString());
  return { ok: true, payload: p, key_fingerprint: fp };
}

export function revokeLocalKey(db, { kid, fingerprint: fp, key_fingerprint, reason }) {
  db.prepare(`insert or ignore into revoked_activation_keys(id,kid,key_fingerprint,reason,created_at) values(?,?,?,?,?)`)
    .run(crypto.randomUUID(), kid || null, key_fingerprint || fp || null, reason || null, new Date().toISOString());
}
export function restoreLocalKey(db, kid) {
  db.prepare("delete from revoked_activation_keys where kid=?").run(kid);
}

// ---- Signed device commands (TDBR2) and signed cloud policy ----
export function verifySignedCommand(token, opts = {}) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3 || parts[0] !== CMD_PREFIX) return { ok: false, error: "صيغة الأمر غير صحيحة" };
  const body = `${parts[0]}.${parts[1]}`;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); }
  catch { return { ok: false, error: "بيانات الأمر تالفة" }; }
  if (!verifyBody(body, parts[2], publicSpki(opts))) return { ok: false, error: "الأمر غير موقّع من قِبل تَدبير أو مُعدَّل" };
  if (!payload?.kid || !UUID_RE.test(payload.kid) || !["update", "revoke", "restore"].includes(payload.cmd)) {
    return { ok: false, error: "بيانات الأمر ناقصة أو غير معروفة" };
  }
  return { ok: true, payload, fingerprint: fingerprint(token) };
}

export function verifySignedPolicy(policy, opts = {}) {
  if (!policy || typeof policy !== "object" || typeof policy.sig !== "string") return false;
  const { sig, ...unsigned } = policy;
  return verifyBody(JSON.stringify(unsigned), sig, publicSpki(opts));
}

function mergePayloadChanges(db, kid, changes) {
  const row = db.prepare("select * from activation where id=1").get();
  if (!row?.key_payload_json || row.kid !== kid) return null;
  let payload;
  try { payload = JSON.parse(row.key_payload_json); } catch { return null; }
  const clean = sanitizeChanges(changes);
  if (!Object.keys(clean).length) return null;
  const before = { ...payload };
  Object.assign(payload, clean);
  db.prepare("update activation set key_payload_json=? where id=1").run(JSON.stringify(payload));
  return { before, after: payload };
}

export function applySignedCommand(db, token, { now = new Date(), ...opts } = {}) {
  const check = verifySignedCommand(token, opts);
  if (!check.ok) return check;
  const { payload, fingerprint: fp } = check;
  const row = db.prepare("select * from activation where id=1").get();
  if (!row?.key_payload_json) return { ok: false, error: "الجهاز غير مُنشّط بعد" };
  const current = JSON.parse(row.key_payload_json);
  if (current.kid !== payload.kid) return { ok: false, error: "الأمر يخص مفتاحًا آخر غير المفعّل على هذا الجهاز" };
  const seen = db.prepare("select 1 from applied_license_commands where command_fingerprint=?").get(fp);
  if (seen) return { ok: false, error: "تم تطبيق هذا الأمر مسبقًا" };

  let detail = {};
  if (payload.cmd === "revoke") {
    revokeLocalKey(db, { kid: payload.kid, reason: payload.reason || null });
    detail = { status: "revoked", reason: payload.reason || null };
  } else if (payload.cmd === "restore") {
    restoreLocalKey(db, payload.kid);
    detail = { status: "restored", reason: payload.reason || null };
  } else {
    const merged = mergePayloadChanges(db, payload.kid, payload.changes);
    if (!merged) return { ok: false, error: "لا توجد تغييرات صالحة في الأمر" };
    detail = { before: merged.before, after: merged.after, reason: payload.reason || null };
  }
  db.prepare("insert into applied_license_commands(id,command_fingerprint,kid,cmd,reason,payload_json,applied_at) values(?,?,?,?,?,?,?)")
    .run(crypto.randomUUID(), fp, payload.kid, payload.cmd, payload.reason || null, JSON.stringify(payload), now.toISOString());
  return { ok: true, cmd: payload.cmd, changes: sanitizeChanges(payload.changes), reason: payload.reason || null, detail, activation: activationSummary(db, { now }) };
}

export function applySignedPolicy(db, policy, { now = new Date(), ...opts } = {}) {
  if (!verifySignedPolicy(policy, opts)) return { ok: false, error: "ملف السياسة غير موقّع من قِبل تَدبير" };
  if (policy.v !== 1 || !policy.keys || typeof policy.keys !== "object") return { ok: false, error: "صيغة ملف السياسة غير صحيحة" };
  const last = qGetMeta(db, "last_license_policy_iat");
  if (last && String(policy.iat || "") <= last) return { ok: true, applied: false, reason: "السياسة محدّثة بالفعل" };
  const row = db.prepare("select * from activation where id=1").get();
  if (!row?.key_payload_json) return { ok: false, error: "الجهاز غير مُنشّط بعد" };
  const kid = row.kid;
  const entry = policy.keys[kid];
  let action = "none";
  if (entry?.revoked) {
    revokeLocalKey(db, { kid, reason: entry.reason || "إلغاء عبر السياسة السحابية" });
    action = "revoked";
  } else {
    restoreLocalKey(db, kid);
    if (entry) {
      const { revoked: _r, reason: _reason, iat: _iat, ...changes } = entry;
      if (mergePayloadChanges(db, kid, changes)) action = "updated";
    } else action = "restored";
  }
  qSetMeta(db, "last_license_policy_iat", String(policy.iat || ""));
  return { ok: true, applied: true, action, activation: activationSummary(db, { now }) };
}

function qGetMeta(db, key) { return db.prepare("select value from meta where key=?").get(key)?.value ?? null; }
function qSetMeta(db, key, value) {
  db.prepare("insert into meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value").run(key, String(value));
}
