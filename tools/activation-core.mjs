// Shared Ed25519 signing/verification for offline activation keys, signed commands and cloud policy.
// Owner private key NEVER lives in the repo or in the desktop installer.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const KEY_PREFIX = "TDBR1";
export const CMD_PREFIX = "TDBR2";
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ownerPaths() {
  const ownerDir = process.env.TADBER_OWNER_KEY_DIR
    || path.join(process.env.APPDATA || path.join(os.homedir(), ".config"), "Tadber POS", "owner");
  return {
    ownerDir,
    privateKeyFile: path.join(ownerDir, "activation-private.pem"),
    licensesFile: path.join(ownerDir, "licenses.json"),
    publicKeyModule: path.join(ROOT, "apps", "desktop-local", "src", "activation-public-key.js"),
  };
}

export function b64url(buf) { return Buffer.from(buf).toString("base64url"); }
export function unb64url(str) { return Buffer.from(String(str || ""), "base64url"); }

export function publicSpkiFromPrivate(privateKeyPem) {
  return crypto.createPublicKey(crypto.createPrivateKey(privateKeyPem))
    .export({ type: "spki", format: "der" }).toString("base64");
}

export function loadPrivateKey(file = ownerPaths().privateKeyFile) {
  if (!fs.existsSync(file)) {
    throw new Error(`Owner private key not found at ${file}. Run: node tools/activation-keys.mjs init`);
  }
  return fs.readFileSync(file, "utf8");
}

export function loadEmbeddedPublicKey(modulePath = ownerPaths().publicKeyModule) {
  const mod = fs.readFileSync(modulePath, "utf8");
  const m = mod.match(/export const ACTIVATION_PUBLIC_KEY_SPKI\s*=\s*"([^"]+)"/);
  if (!m) throw new Error("Cannot read embedded public key from " + modulePath);
  return m[1];
}

export function signBody(body, privateKeyPem) {
  return crypto.sign(null, Buffer.from(body, "utf8"), crypto.createPrivateKey(privateKeyPem)).toString("base64url");
}

export function verifyBody(body, sigB64url, publicKeySpki) {
  try {
    const pub = crypto.createPublicKey({ key: Buffer.from(publicKeySpki, "base64"), format: "der", type: "spki" });
    return crypto.verify(null, Buffer.from(body, "utf8"), pub, unb64url(sigB64url));
  } catch { return false; }
}

export function signToken(prefix, payload, privateKeyPem) {
  const body = `${prefix}.${b64url(JSON.stringify(payload))}`;
  return `${body}.${signBody(body, privateKeyPem)}`;
}

export function verifyToken(token, expectedPrefix, publicKeySpki) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3 || parts[0] !== expectedPrefix) {
    return { ok: false, error: "صيغة الرمز غير صحيحة" };
  }
  if (!verifyBody(`${parts[0]}.${parts[1]}`, parts[2], publicKeySpki)) {
    return { ok: false, error: "التوقيع غير صالح أو تم تعديل الرمز" };
  }
  try {
    const payload = JSON.parse(unb64url(parts[1]).toString("utf8"));
    if (!payload || typeof payload !== "object") throw new Error("bad payload");
    return { ok: true, payload };
  } catch {
    return { ok: false, error: "بيانات الرمز تالفة" };
  }
}

export function signActivationKey(payload, privateKeyPem) {
  return signToken(KEY_PREFIX, payload, privateKeyPem);
}

export function signCommand(payload, privateKeyPem) {
  return signToken(CMD_PREFIX, payload, privateKeyPem);
}

// Cloud policy file: a small signed JSON document a device can check when online.
export function signPolicy(policy, privateKeyPem) {
  const { sig: _ignored, ...unsigned } = policy;
  const body = JSON.stringify(unsigned);
  return { ...unsigned, sig: signBody(body, privateKeyPem) };
}

export function verifyPolicy(policy, publicKeySpki) {
  if (!policy || typeof policy !== "object" || !policy.sig) return false;
  const { sig, ...unsigned } = policy;
  return verifyBody(JSON.stringify(unsigned), sig, publicKeySpki);
}

export function keyFingerprint(token) {
  return crypto.createHash("sha256").update(String(token).trim()).digest("hex").slice(0, 16);
}
