#!/usr/bin/env node
// Local owner-only License Manager (127.0.0.1:4390).
// Stores license records outside the repo in %APPDATA%\Tadber POS\owner\licenses.json.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  KEY_PREFIX, CMD_PREFIX, UUID_RE, ownerPaths, loadPrivateKey, loadEmbeddedPublicKey,
  publicSpkiFromPrivate, signActivationKey, signCommand, signPolicy, keyFingerprint,
} from "../activation-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.TADBER_LICENSE_PORT || 4390);
const paths = ownerPaths();

function emptyStore() {
  return { v: 1, updated_at: new Date().toISOString(), licenses: [], commands: [] };
}
function loadStore() {
  if (!fs.existsSync(paths.licensesFile)) return emptyStore();
  try {
    const data = JSON.parse(fs.readFileSync(paths.licensesFile, "utf8"));
    return { ...emptyStore(), ...data, licenses: Array.isArray(data.licenses) ? data.licenses : [], commands: Array.isArray(data.commands) ? data.commands : [] };
  } catch { return emptyStore(); }
}
function saveStore(store) {
  fs.mkdirSync(paths.ownerDir, { recursive: true });
  store.updated_at = new Date().toISOString();
  if (fs.existsSync(paths.licensesFile)) fs.copyFileSync(paths.licensesFile, paths.licensesFile + ".bak");
  const tmp = paths.licensesFile + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, paths.licensesFile);
}
function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(data);
}
function download(res, name, text, type = "application/json; charset=utf-8") {
  res.writeHead(200, { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" });
  res.end(text);
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error("JSON غير صالح"), { status: 400 }); }
}
function validateFeatures(features) {
  if (!features || typeof features !== "object") return { cloud_sync: true, reports: true, hr: false };
  const out = {};
  for (const [k, v] of Object.entries(features)) {
    if (/^[a-z0-9_]{1,32}$/.test(k)) out[k] = !!v;
  }
  return out;
}
function num(v, fallback, min, max, label) {
  if (v === undefined || v === "" || v === null) return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw Object.assign(new Error(`${label} يجب أن يكون بين ${min} و ${max}`), { status: 400 });
  return n;
}
function expires(value) {
  if (!value) return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw Object.assign(new Error("تاريخ الانتهاء غير صالح"), { status: 400 });
  return d.toISOString().slice(0, 10);
}

function buildPolicy(store, privateKeyPem) {
  const keys = {};
  for (const lic of store.licenses) {
    const lastCommand = [...store.commands].reverse().find((c) => c.kid === lic.kid);
    const revoked = lic.status === "revoked" || lastCommand?.cmd === "revoke";
    keys[lic.kid] = {
      revoked,
      plan: lic.plan,
      max_users: lic.max_users,
      max_devices: lic.max_devices,
      exp: lic.expires,
      features: lic.features,
      reason: lastCommand?.reason || null,
      iat: lastCommand?.created_at || lic.issued_at,
    };
  }
  return signPolicy({ v: 1, iat: new Date().toISOString(), keys }, privateKeyPem);
}

function serveStatic(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const rel = url.pathname === "/" ? "/index.html" : url.pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); return res.end("Not found");
  }
  const ext = path.extname(file).toLowerCase();
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
  res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(res);
}

async function handle(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const m = req.method || "GET";
  const p = url.pathname;
  try {
    const privateKeyReady = fs.existsSync(paths.privateKeyFile);
    if (m === "GET" && p === "/api/state") {
      let spki = null;
      try { spki = loadEmbeddedPublicKey(); } catch {}
      return json(res, 200, {
        privateKeyReady,
        publicKeyReady: !!spki,
        keyFingerprint: spki ? crypto.createHash("sha256").update(spki).digest("hex").slice(0, 16) : null,
        ownerDir: paths.ownerDir,
        privateKeyFile: paths.privateKeyFile,
        licensesFile: paths.licensesFile,
        store: loadStore(),
      });
    }
    if (m === "POST" && p === "/api/init") {
      if (privateKeyReady) throw Object.assign(new Error("المفتاح الخاص موجود مسبقًا؛ لا تُعد إنشاؤه إلا بعد أخذ نسخة احتياطية"), { status: 409 });
      const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
      const pem = privateKey.export({ type: "pkcs8", format: "pem" });
      fs.mkdirSync(paths.ownerDir, { recursive: true });
      fs.writeFileSync(paths.privateKeyFile, pem, { mode: 0o600 });
      const spki = publicSpkiFromPrivate(pem);
      fs.writeFileSync(paths.publicKeyModule, `// Public verification key (NOT a secret). Generated by tools/license-manager.\nexport const ACTIVATION_PUBLIC_KEY_SPKI = "${spki}";\n`);
      return json(res, 200, { ok: true, publicKeyWritten: paths.publicKeyModule });
    }
    if (!privateKeyReady) throw Object.assign(new Error("المفتاح الخاص غير موجود. شغّل init أولًا"), { status: 400 });
    const privateKeyPem = loadPrivateKey();

    if (m === "POST" && p === "/api/licenses") {
      const body = await readBody(req);
      const store = loadStore();
      const tid = String(body.tenant || crypto.randomUUID()).trim().toLowerCase();
      if (!UUID_RE.test(tid)) throw Object.assign(new Error("معرّف المستأجر يجب أن يكون UUID صحيحًا"), { status: 400 });
      const payload = {
        kid: crypto.randomUUID(), tid,
        plan: String(body.plan || "standard").trim().slice(0, 40) || "standard",
        max_users: num(body.max_users, 10, 1, 10000, "عدد الحسابات"),
        max_devices: num(body.max_devices, 2, 1, 1000, "عدد الأجهزة"),
        exp: expires(body.expires),
        name: String(body.name || "").trim().slice(0, 120),
        features: validateFeatures(body.features),
        iat: new Date().toISOString(),
      };
      const key = signActivationKey(payload, privateKeyPem);
      const lic = { ...payload, key, fingerprint: keyFingerprint(key), status: "active", note: String(body.note || "").slice(0, 500), issued_at: payload.iat };
      store.licenses.push(lic);
      saveStore(store);
      return json(res, 200, { ok: true, license: lic });
    }

    const cmdMatch = p.match(/^\/api\/licenses\/([0-9a-f-]{36})\/command$/i);
    if (m === "POST" && cmdMatch) {
      const kid = cmdMatch[1].toLowerCase();
      const store = loadStore();
      const lic = store.licenses.find((x) => x.kid === kid);
      if (!lic) throw Object.assign(new Error("المفتاح غير موجود في السجل"), { status: 404 });
      const body = await readBody(req);
      const action = String(body.cmd || "");
      if (!["update", "revoke", "restore"].includes(action)) throw Object.assign(new Error("نوع الأمر غير معروف"), { status: 400 });
      const changes = {};
      if (body.plan !== undefined) changes.plan = String(body.plan).trim().slice(0, 40);
      if (body.max_users !== undefined) changes.max_users = num(body.max_users, lic.max_users, 1, 10000, "عدد الحسابات");
      if (body.max_devices !== undefined) changes.max_devices = num(body.max_devices, lic.max_devices, 1, 1000, "عدد الأجهزة");
      if (body.expires !== undefined) changes.exp = expires(body.expires);
      if (body.features !== undefined) changes.features = validateFeatures(body.features);
      const iat = new Date().toISOString();
      const token = signCommand({ kid, cmd: action, changes, reason: String(body.reason || "").slice(0, 300), iat }, privateKeyPem);
      const command = { id: crypto.randomUUID(), kid, cmd: action, changes, reason: String(body.reason || "").slice(0, 300), iat, token, fingerprint: keyFingerprint(token) };
      store.commands.push(command);
      if (action === "revoke") lic.status = "revoked";
      if (action === "restore") lic.status = "active";
      if (action === "update") Object.assign(lic, changes);
      saveStore(store);
      return json(res, 200, { ok: true, command });
    }

    if (m === "GET" && p === "/api/export-policy") {
      const policy = buildPolicy(loadStore(), privateKeyPem);
      return download(res, "license-policy.json", JSON.stringify(policy, null, 2));
    }
    if (m === "GET" && p === "/api/backup") {
      return download(res, `tadber-licenses-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(loadStore(), null, 2));
    }
    if (m === "POST" && p === "/api/restore") {
      const body = await readBody(req);
      if (!Array.isArray(body.licenses) || !Array.isArray(body.commands)) {
        throw Object.assign(new Error("ملف النسخة الاحتياطية غير صالح"), { status: 400 });
      }
      saveStore({ v: 1, updated_at: new Date().toISOString(), licenses: body.licenses, commands: body.commands });
      return json(res, 200, { ok: true, licenses: body.licenses.length });
    }
    if (m === "GET" && p === "/api/public-key") {
      return download(res, "activation-public-key.js", fs.readFileSync(paths.publicKeyModule), "text/javascript; charset=utf-8");
    }
    if (p.startsWith("/api/")) return json(res, 404, { error: "Not found" });
    return serveStatic(req, res);
  } catch (e) {
    return json(res, e.status || 500, { error: e instanceof Error ? e.message : String(e) });
  }
}

http.createServer((req, res) => { handle(req, res).catch((e) => json(res, 500, { error: e.message })); })
  .listen(PORT, "127.0.0.1", () => console.log(`[tadber-license-manager] http://127.0.0.1:${PORT}`));
