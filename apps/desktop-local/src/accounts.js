import crypto from "node:crypto";
import { CloudError } from "./cloud.js";
import { q } from "./db.js";
import { activationSummary } from "./activation.js";

const SESSION_TTL_DAYS = 30;
const nowIso = () => new Date().toISOString();
const rid = (p) => `${p}_${crypto.randomUUID()}`;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const expected = Buffer.from(parts[2], "hex");
  const actual = crypto.scryptSync(String(password), parts[1], expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function setupState(db) {
  const users = db.prepare("select count(*) c from local_users").get().c;
  const activation = activationSummary(db);
  if (users === 0) return { state: "needs_manager", activated: false, activation: null, activation_effective: false };
  if (!activation) return { state: "needs_activation", activated: false, activation: null, activation_effective: false };
  if (q.getMeta(db, "config_done") !== "1") return { state: "needs_config", activated: true, activation, activation_effective: activation.effective !== false };
  if (q.getMeta(db, "onboarding_users_done") !== "1") return { state: "needs_extra_users", activated: true, activation, activation_effective: activation.effective !== false };
  return { state: "ready", activated: true, activation, activation_effective: activation.effective !== false };
}

export function listUsers(db) {
  return db.prepare(`select id, tenant_id, username, display_name, role, is_active, created_at, updated_at, synced_at
    from local_users order by created_at`).all().map((u) => ({ ...u, is_active: !!u.is_active }));
}

export function getUser(db, id) {
  return db.prepare("select id, username, display_name, role, is_active from local_users where id=?").get(id) || null;
}

export function createLocalUser(db, { username, display_name, password, role = "cashier", created_by = null, requireActivation = true }, tenantId = null) {
  const cleanUser = String(username || "").trim().toLowerCase();
  const cleanName = String(display_name || "").trim();
  if (!cleanUser || cleanUser.length < 3) throw new CloudError("اسم المستخدم/الإيميل يجب أن يكون 3 أحرف على الأقل", 400);
  if (!cleanName) throw new CloudError("الاسم الظاهر مطلوب (يظهر في سجل العمليات)", 400);
  if (!password || String(password).length < 6) throw new CloudError("كلمة المرور يجب أن تكون 6 أحرف على الأقل", 400);
  if (!["manager", "cashier"].includes(role)) throw new CloudError("الدور يجب أن يكون manager أو cashier", 400);
  if (requireActivation) {
    const st = setupState(db);
    if (!st.activated) throw new CloudError("يلزم تفعيل النظام بمفتاح تنشيط أولًا", 403);
    const maxUsers = Number(st.activation?.max_users || 10);
    const count = db.prepare("select count(*) c from local_users").get().c;
    if (count >= maxUsers) throw new CloudError(`مفتاح التنشيط يسمح بـ ${maxUsers} حساب كحد أقصى`, 403);
  }
  if (db.prepare("select 1 from local_users where username=?").get(cleanUser)) {
    throw new CloudError("اسم المستخدم/الإيميل مستخدم مسبقًا", 409);
  }
  const id = rid("usr");
  db.prepare(`insert into local_users(id,tenant_id,username,display_name,role,password_hash,is_active,created_at,created_by)
    values(?,?,?,?,?,?,1,?,?)`).run(id, tenantId, cleanUser, cleanName, role, hashPassword(password), nowIso(), created_by);
  return { id, username: cleanUser, display_name: cleanName, role, is_active: true };
}

export function updateLocalUser(db, id, patch, actor) {
  const row = db.prepare("select * from local_users where id=?").get(id);
  if (!row) throw new CloudError("المستخدم غير موجود", 404);
  const before = { username: row.username, display_name: row.display_name, role: row.role, is_active: !!row.is_active };
  let passwordChanged = false;
  const displayName = patch.display_name !== undefined ? String(patch.display_name).trim() : row.display_name;
  const role = patch.role !== undefined ? String(patch.role) : row.role;
  const isActive = patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : row.is_active;
  if (!displayName) throw new CloudError("الاسم الظاهر مطلوب", 400);
  if (!["manager", "cashier"].includes(role)) throw new CloudError("دور غير صالح", 400);
  if (role === "cashier" && isActive === 0 && row.role === "manager" && actor?.id === id) {
    throw new CloudError("لا يمكنك تعطيل حساب المدير الحالي", 400);
  }
  let hash = row.password_hash;
  if (patch.password) {
    if (String(patch.password).length < 6) throw new CloudError("كلمة المرور يجب أن تكون 6 أحرف على الأقل", 400);
    hash = hashPassword(patch.password);
    passwordChanged = true;
  }
  db.prepare(`update local_users set display_name=?, role=?, is_active=?, password_hash=?, updated_at=? where id=?`)
    .run(displayName, role, isActive, hash, nowIso(), id);
  return {
    id,
    before,
    after: { username: row.username, display_name: displayName, role, is_active: !!isActive, password_changed: passwordChanged },
  };
}

export function localLogin(db, usernameOrEmail, password) {
  const clean = String(usernameOrEmail || "").trim().toLowerCase();
  const row = db.prepare("select * from local_users where username=? and is_active=1").get(clean);
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new CloudError("بيانات الدخول غير صحيحة", 401);
  }
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 86400000).toISOString();
  db.prepare("insert into local_sessions(token,user_id,created_at,expires_at) values(?,?,?,?)")
    .run(token, row.id, nowIso(), expires);
  return {
    token,
    user: { id: row.id, username: row.username, display_name: row.display_name, role: row.role },
    expires_at: expires,
  };
}

export function localLogout(db, token) {
  if (token) db.prepare("delete from local_sessions where token=?").run(token);
}

export function actorFromToken(db, token) {
  if (!token) return null;
  const row = db.prepare(`select s.token, s.expires_at, u.id, u.username, u.display_name, u.role, u.is_active, u.tenant_id
    from local_sessions s join local_users u on u.id=s.user_id where s.token=?`).get(token);
  if (!row || !row.is_active) return null;
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return null;
  db.prepare("update local_sessions set last_seen_at=? where token=?").run(nowIso(), token);
  return {
    token: row.token,
    id: row.id,
    username: row.username,
    name: row.display_name,
    role: row.role,
    tenant_id: row.tenant_id,
  };
}

export function requireActor(db, token) {
  const actor = actorFromToken(db, token);
  if (!actor) throw new CloudError("يلزم تسجيل الدخول", 401);
  return actor;
}

export function requireManager(db, token) {
  const actor = requireActor(db, token);
  if (actor.role !== "manager") throw new CloudError("هذه العملية مقتصرة على المدراء فقط", 403);
  return actor;
}

export function bootstrapManager(db, { username, display_name, password }) {
  if (db.prepare("select count(*) c from local_users").get().c > 0) {
    throw new CloudError("يوجد مدير مُنشأ مسبقًا على هذا الجهاز", 409);
  }
  return createLocalUser(db, { username, display_name, password, role: "manager", requireActivation: false });
}
