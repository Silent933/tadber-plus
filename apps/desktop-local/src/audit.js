import crypto from "node:crypto";
import { authedFetch } from "./cloud.js";

function getSession(db) {
  const row = db.prepare("select * from session where id=1").get();
  return row?.access_token ? row : null;
}
function saveSession(db, s) {
  db.prepare(`update session set access_token=?,refresh_token=?,expires_at=?,user_id=?,email=?,tenant_id=? where id=1`)
    .run(s?.access_token ?? null, s?.refresh_token ?? null, s?.expires_at ?? null, s?.user_id ?? null, s?.email ?? null, s?.tenant_id ?? null);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nowIso = () => new Date().toISOString();

function safeJson(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") { try { return JSON.parse(v); } catch { return { value: v }; } }
  return v;
}

export function logActivity(db, actor, action, entityType = null, entityId = null, details = {}) {
  const { before = null, after = null, ...rest } = details || {};
  const id = `log_${crypto.randomUUID()}`;
  const tenantId = actor?.tenant_id || null;
  const actorId = actor?.id || "system";
  const actorName = actor?.name || "النظام";
  const actorRole = actor?.role || "system";
  db.prepare(`insert into activity_logs
    (id,tenant_id,actor_user_id,actor_name,actor_role,action,entity_type,entity_id,before_json,after_json,details_json,created_at)
    values(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, tenantId, actorId, actorName, actorRole, String(action), entityType || null,
    UUID_RE.test(String(entityId || "")) ? entityId : null,
    before == null ? null : JSON.stringify(before),
    after == null ? null : JSON.stringify(after),
    JSON.stringify(rest ?? {}),
    nowIso()
  );
  return id;
}

export function listActivity(db, { actor, action, from, to, limit = 200 } = {}) {
  const clauses = [];
  const params = [];
  if (actor) { clauses.push("actor_name like ?"); params.push(`%${actor}%`); }
  if (action) { clauses.push("action like ?"); params.push(`%${action}%`); }
  if (from) { clauses.push("created_at >= ?"); params.push(String(from)); }
  if (to) { clauses.push("created_at <= ?"); params.push(String(to)); }
  const where = clauses.length ? " where " + clauses.join(" and ") : "";
  return db.prepare(`select * from activity_logs${where} order by created_at desc limit ?`).all(...params, Math.min(Number(limit) || 200, 1000))
    .map((r) => ({
      ...r,
      before_json: safeJson(r.before_json),
      after_json: safeJson(r.after_json),
      details_json: safeJson(r.details_json),
    }));
}

export async function pushActivityToCloud(cfg, db, { deviceId = "desktop", max = 100 } = {}) {
  const session = getSession(db);
  if (!session?.access_token) return { pushed: 0, skipped: "not_signed_in" };
  const rows = db.prepare("select * from activity_logs where synced_at is null order by created_at limit ?").all(max);
  if (!rows.length) return { pushed: 0 };
  let ok = 0;
  const errors = [];
  for (const r of rows) {
    const payload = {
      tenant_id: r.tenant_id || session.tenant_id || null,
      // Local users are not cloud users: leave actor_user_id null so the cloud
      // never misattributes a cashier action to the manager who connected sync.
      actor_user_id: null,
      action: r.action,
      entity_type: r.entity_type,
      entity_id: UUID_RE.test(String(r.entity_id || "")) ? r.entity_id : null,
      before_json: safeJson(r.before_json),
      after_json: safeJson(r.after_json),
      reason: `${r.actor_name} (${r.actor_role})`,
      device_info: {
        app: "tadber-desktop-local",
        device_id: deviceId,
        actor_name: r.actor_name,
        actor_role: r.actor_role,
        local_actor_id: r.actor_user_id,
        local_log_id: r.id,
      },
      created_at: r.created_at,
    };
    if (!payload.tenant_id) { errors.push({ id: r.id, error: "tenant_id missing" }); continue; }
    try {
      await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s),
        "/rest/v1/audit_logs", { method: "POST", body: payload, headers: { Prefer: "return=minimal" } });
      db.prepare("update activity_logs set synced_at=? where id=?").run(nowIso(), r.id);
      ok++;
    } catch (e) {
      errors.push({ id: r.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { pushed: ok, errors };
}
