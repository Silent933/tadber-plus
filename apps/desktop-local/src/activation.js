import crypto from "node:crypto";
import { ACTIVATION_PUBLIC_KEY_SPKI } from "./activation-public-key.js";

const PREFIX = "TDBR1";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function verifyActivationKey(key, { now = new Date(), publicKeySpki = process.env.TADBER_ACTIVATION_PUBLIC_KEY_SPKI || ACTIVATION_PUBLIC_KEY_SPKI } = {}) {
  const parts = String(key || "").trim().split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) {
    return { ok: false, error: "صيغة مفتاح التنشيط غير صحيحة" };
  }
  const body = `${parts[0]}.${parts[1]}`;
  let sig, payload;
  try {
    sig = Buffer.from(parts[2], "base64url");
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "مفتاح التنشيط تالف" };
  }
  const pub = crypto.createPublicKey({ key: Buffer.from(publicKeySpki, "base64"), format: "der", type: "spki" });
  let valid = false;
  try { valid = crypto.verify(null, Buffer.from(body, "utf8"), pub, sig); } catch { valid = false; }
  if (!valid) return { ok: false, error: "مفتاح التنشيط غير موقّع من قِبل تَدبير أو مُعدَّل" };
  if (!payload?.kid || !UUID_RE.test(String(payload.tid || ""))) {
    return { ok: false, error: "بيانات مفتاح التنشيط ناقصة" };
  }
  if (payload.exp && new Date(payload.exp + "T23:59:59Z").getTime() < now.getTime()) {
    return { ok: false, error: "انتهت صلاحية مفتاح التنشيط" };
  }
  return { ok: true, payload };
}

export function activationSummary(db) {
  const row = db.prepare("select * from activation where id=1").get();
  if (!row?.key_payload_json) return null;
  try { return { ...JSON.parse(row.key_payload_json), activated_at: row.activated_at, key_fingerprint: row.key_fingerprint }; }
  catch { return null; }
}

export function activateLocal(db, key, { now = new Date(), ...verifyOpts } = {}) {
  const check = verifyActivationKey(key, { now, ...verifyOpts });
  if (!check.ok) return check;
  const p = check.payload;
  const fingerprint = crypto.createHash("sha256").update(String(key).trim()).digest("hex").slice(0, 16);
  const revoked = db.prepare("select 1 from revoked_activation_keys where kid=? or key_fingerprint=?").get(p.kid, fingerprint);
  if (revoked) return { ok: false, error: "تم إبطال مفتاح التنشيط هذا" };
  const existing = db.prepare("select * from activation where id=1").get();
  if (existing?.key_payload_json) {
    const cur = JSON.parse(existing.key_payload_json);
    if (cur.tid !== p.tid) return { ok: false, error: "مفتاح التنشيط يخص مستأجرًا آخر غير المفعّل على هذا الجهاز" };
  }
  db.prepare(`insert into activation(id,tenant_id,kid,key_fingerprint,key_payload_json,activated_at)
    values(1,?,?,?,?,?) on conflict(id) do update set tenant_id=excluded.tenant_id, kid=excluded.kid,
    key_fingerprint=excluded.key_fingerprint, key_payload_json=excluded.key_payload_json, activated_at=excluded.activated_at`)
    .run(p.tid, p.kid, fingerprint, JSON.stringify(p), now.toISOString());
  return { ok: true, payload: p, key_fingerprint: fingerprint };
}

export function revokeLocalKey(db, { kid, fingerprint, key_fingerprint, reason }) {
  db.prepare(`insert or ignore into revoked_activation_keys(kid,key_fingerprint,reason,created_at) values(?,?,?,?)`)
    .run(kid || null, key_fingerprint || fingerprint || null, reason || null, new Date().toISOString());
}
