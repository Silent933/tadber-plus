import crypto from "node:crypto";
import { q, transaction } from "./db.js";
import { authedFetch, CloudError } from "./cloud.js";
import { logActivity, pushActivityToCloud } from "./audit.js";
import { recordLocalSale, applyStockDelta, enqueueOutboxEvent } from "./links.js";
import { pushModuleRow, canPushModule, detectCapabilities, moduleMapping } from "./cloud-sync.js";

export function getSession(db) {
  const row = db.prepare("select * from session where id=1").get();
  if (!row?.access_token) return null;
  return row;
}
export function saveSession(db, s) {
  db.prepare(`update session set access_token=?,refresh_token=?,expires_at=?,user_id=?,email=?,tenant_id=? where id=1`)
    .run(s?.access_token ?? null, s?.refresh_token ?? null, s?.expires_at ?? null, s?.user_id ?? null, s?.email ?? null, s?.tenant_id ?? null);
}
export function clearSession(db) { saveSession(db, null); }
export function requireSession(db) {
  const s = getSession(db);
  if (!s?.access_token) throw new CloudError("Not signed in", 401);
  return s;
}

function rid(prefix = "evt") { return `${prefix}_${crypto.randomUUID()}`; }
function nowIso() { return new Date().toISOString(); }

export function activeTenantId(db) {
  const act = db.prepare("select tenant_id from activation where id=1").get();
  return act?.tenant_id || getSession(db)?.tenant_id || null;
}

export function upsertVariant(db, v) {
  db.prepare(`insert into local_variants(id,tenant_id,product_id,name,sku,barcode,unit_id,price,currency_code,is_active,updated_at,pricing_mode,fx_price,fx_currency,rounding_rule)
    values(@id,@tenant_id,@product_id,@name,@sku,@barcode,@unit_id,@price,@currency_code,@is_active,@updated_at,@pricing_mode,@fx_price,@fx_currency,@rounding_rule)
    on conflict(id) do update set
      name=excluded.name, sku=excluded.sku, barcode=excluded.barcode, unit_id=excluded.unit_id,
      price=coalesce(excluded.price,local_variants.price),
      currency_code=coalesce(excluded.currency_code,local_variants.currency_code),
      pricing_mode=coalesce(excluded.pricing_mode,local_variants.pricing_mode),
      fx_price=coalesce(excluded.fx_price,local_variants.fx_price),
      fx_currency=coalesce(excluded.fx_currency,local_variants.fx_currency),
      rounding_rule=coalesce(excluded.rounding_rule,local_variants.rounding_rule),
      is_active=excluded.is_active, updated_at=excluded.updated_at`)
    .run({
      id: v.id, tenant_id: v.tenant_id ?? null, product_id: v.product_id ?? null,
      name: v.name ?? v.variant_name ?? v.product_name ?? "", sku: v.sku ?? null,
      barcode: v.barcode ?? null, unit_id: v.base_unit_id ?? v.unit_id ?? null,
      price: v.price ?? v.default_price ?? null, currency_code: v.currency_code ?? null,
      is_active: v.is_active === false ? 0 : 1, updated_at: v.updated_at ?? nowIso(),
      pricing_mode: v.pricing_mode ?? null, fx_price: v.fx_price ?? null,
      fx_currency: v.fx_currency ?? null, rounding_rule: v.rounding_rule ?? null,
    });
}

export function setStock(db, tenantId, warehouseId, variantId, onHand) {
  db.prepare(`insert into local_stock(tenant_id,warehouse_id,variant_id,on_hand_qty,local_dirty,updated_at)
    values(?,?,?,?,0,?) on conflict(tenant_id,warehouse_id,variant_id)
    do update set on_hand_qty=excluded.on_hand_qty, updated_at=excluded.updated_at where local_stock.local_dirty=0`)
    .run(tenantId, warehouseId, variantId, Number(onHand || 0), nowIso());
}

export function searchCatalog(db, term, limit = 30) {
  const t = (term || "").trim();
  if (!t) return db.prepare(`select * from local_variants where is_active=1 order by name limit ?`).all(limit);
  const like = `%${t}%`;
  return db.prepare(`select * from local_variants where is_active=1 and (name like ? or sku like ? or barcode like ?) order by name limit ?`)
    .all(like, like, like, limit);
}

export function lookupBarcode(db, barcode) {
  return db.prepare(`select * from local_variants where barcode=? and is_active=1 limit 1`).get(String(barcode).trim()) || null;
}

export function localStock(db, tenantId, warehouseId, variantId) {
  const row = db.prepare(`select on_hand_qty from local_stock where tenant_id=? and warehouse_id=? and variant_id=?`).get(tenantId, warehouseId, variantId);
  return row ? Number(row.on_hand_qty) : null;
}

export function listOutbox(db, status) {
  if (status) return db.prepare(`select * from sync_outbox where status=? order by created_at`).all(status);
  return db.prepare(`select * from sync_outbox order by created_at desc limit 200`).all();
}

export function enqueueEvent(db, { id, eventType, entityId, payload }) {
  return enqueueOutboxEvent(db, { id, eventType, entityId, payload });
}

function addConflict(db, { kind, refId, message, details }) {
  db.prepare(`insert into conflicts(id,kind,ref_id,message,details_json,created_at) values(?,?,?,?,?,?)`)
    .run(rid("conf"), kind, refId ?? null, message, JSON.stringify(details ?? {}), nowIso());
}

function applyLocalStockDelta(db, tenantId, warehouseId, lines, sign) {
  applyStockDelta(db, tenantId, warehouseId, lines, sign);
}

function resolveShiftId(db, shiftId) {
  if (!shiftId) return null;
  const row = db.prepare(`select server_shift_id from local_shifts where id=?`).get(shiftId);
  return row?.server_shift_id || shiftId;
}

export function createLocalSale(db, payload, actor = null) {
  const tenantId = payload.tenant_id ?? activeTenantId(db);
  return transaction(db, () => recordLocalSale(db, payload, actor, tenantId));
}

export function openLocalShift(db, payload, actor = null) {
  const id = payload.idempotency_key || rid("shift_open");
  const tenantId = payload.tenant_id ?? activeTenantId(db);
  const row = { ...payload, tenant_id: tenantId, idempotency_key: id };
  db.prepare(`insert into local_shifts(id,tenant_id,branch_id,terminal_id,opening_cash,status,note,opened_at) values(?,?,?,?,?,?,?,?)`)
    .run(id, tenantId, payload.branch_id ?? null, payload.terminal_id ?? null, Number(payload.opening_cash || 0), "open", payload.note ?? null, nowIso());
  enqueueEvent(db, { id, eventType: "pos.shift.opened", entityId: id, payload: row });
  q.setMeta(db, "active_shift_id", id);
  logActivity(db, actor, "pos.shift.opened", "local_shifts", id, { opening_cash: Number(payload.opening_cash || 0) });
  return { id, status: "open_local" };
}

export function closeLocalShift(db, payload, actor = null) {
  const id = payload.idempotency_key || rid("shift_close");
  const shiftId = payload.shift_id || q.getMeta(db, "active_shift_id");
  if (!shiftId) throw new CloudError("No active shift", 400);
  db.prepare(`update local_shifts set status='closed', closing_cash=?, closed_at=?, note=coalesce(?,note) where id=?`)
    .run(Number(payload.closing_cash || 0), nowIso(), payload.note ?? null, shiftId);
  enqueueEvent(db, { id, eventType: "pos.shift.closed", entityId: id, payload: { ...payload, tenant_id: activeTenantId(db), idempotency_key: id, shift_id: shiftId } });
  q.setMeta(db, "active_shift_id", "");
  logActivity(db, actor, "pos.shift.closed", "local_shifts", shiftId, { closing_cash: Number(payload.closing_cash || 0) });
  return { id, shift_id: shiftId, status: "closed_local" };
}

export function createLocalReturn(db, payload, actor = null) {
  const id = payload.idempotency_key || rid("return");
  const tenantId = payload.tenant_id ?? activeTenantId(db);
  const row = { ...payload, tenant_id: tenantId, idempotency_key: id };
  if (payload.warehouse_id && Array.isArray(payload.lines)) {
    const lines = payload.lines.map((l) => ({ variant_id: l.variant_id, qty: l.qty }));
    applyLocalStockDelta(db, tenantId, payload.warehouse_id, lines, +1);
  }
  enqueueEvent(db, { id, eventType: "pos.return.created", entityId: id, payload: row });
  logActivity(db, actor, "pos.return.created", "local_returns", id, { lines: (payload.lines || []).length, reason: payload.reason || null });
  return { id, status: "pending_local" };
}

export function listConflicts(db) { return db.prepare(`select * from conflicts order by created_at desc limit 200`).all(); }
export function resolveConflict(db, id, note, actor = null) {
  db.prepare(`update conflicts set resolved_at=?, resolution_note=? where id=?`).run(nowIso(), note ?? null, id);
  logActivity(db, actor, "conflict.resolved", "conflicts", id, { note: note || null });
  return { ok: true };
}

export function markEvents(db, ids, status, error) {
  const upd = db.prepare(`update sync_outbox set status=?, last_error=?, attempts=attempts+?, last_attempt_at=? where id=?`);
  const now = nowIso();
  for (const id of ids) upd.run(status, error ?? null, status === "error" ? 1 : 0, now, id);
}

export function syncStatus(db) {
  const pending = db.prepare(`select count(*) c from sync_outbox where status in ('pending','error')`).get().c;
  const errors = db.prepare(`select count(*) c from sync_outbox where status='error'`).get().c;
  const localOnly = db.prepare(`select count(*) c from sync_outbox where status like 'skipped_%'`).get().c;
  const conflicts = db.prepare(`select count(*) c from conflicts where resolved_at is null`).get().c;
  const lastSync = q.getMeta(db, "last_sync_at");
  const lastPull = q.getMeta(db, "last_pull_at");
  const activeShiftId = q.getMeta(db, "active_shift_id") || null;
  return { pending, errors, localOnly, conflicts, lastSync, lastPull, activeShiftId };
}

export async function pullCatalog(cfg, db) {
  requireSession(db);
  const tenantId = activeTenantId(db);
  const since = q.getMeta(db, "catalog_cursor");
  const attempt = async (cols) => {
    const base = `/rest/v1/product_variants?select=${cols}&limit=2000&order=updated_at.asc`;
    const path = since ? `${base}&updated_at=gt.${encodeURIComponent(since)}` : base;
    return authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s), path);
  };
  let variants = null;
  for (const cols of [
    "id,tenant_id,product_id,sku,barcode_primary,is_active,updated_at,products(name)",
    "id,tenant_id,product_id,sku,barcode,is_active,updated_at,products(name)",
    "id,tenant_id,product_id,sku,is_active,updated_at,products(name)",
  ]) {
    try { variants = await attempt(cols); break; } catch (e) {
      if (e?.status === 401 || e?.status === 403) throw e;
    }
  }
  const list = Array.isArray(variants) ? variants : [];
  transaction(db, () => {
    for (const v of list) upsertVariant(db, {
      ...v,
      name: v.products?.name ?? v.name_ar ?? v.name ?? "",
      barcode: v.barcode_primary ?? v.barcode ?? null,
      tenant_id: v.tenant_id || tenantId,
    });
    const max = list.reduce((m, v) => (v.updated_at && v.updated_at > m ? v.updated_at : m), since || "");
    if (max) q.setMeta(db, "catalog_cursor", max);
    q.setMeta(db, "last_pull_at", nowIso());
  });
  try {
    const priceCursor = q.getMeta(db, "price_cursor");
    const pricePath = `/rest/v1/product_prices?select=variant_id,base_price,base_currency_code,updated_at&limit=5000&order=updated_at.asc${priceCursor ? `&updated_at=gt.${encodeURIComponent(priceCursor)}` : ""}`;
    const prices = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s), pricePath);
    if (Array.isArray(prices) && prices.length) {
      const upd = db.prepare(`update local_variants set price=?, currency_code=? where id=?`);
      transaction(db, () => {
        for (const p of prices) upd.run(p.base_price ?? p.price ?? null, p.base_currency_code ?? p.currency_code ?? null, p.variant_id);
        const max = prices.reduce((m, p) => (p.updated_at && p.updated_at > m ? p.updated_at : m), priceCursor || "");
        if (max) q.setMeta(db, "price_cursor", max);
      });
    }
  } catch { /* optional: past schemas may not have product_prices */ }
  return { pulled: list.length, cursor: q.getMeta(db, "catalog_cursor") };
}

export async function pullStock(cfg, db, warehouseId) {
  requireSession(db);
  const tenantId = activeTenantId(db);
  if (!tenantId || !warehouseId) throw new CloudError("tenant_id and warehouse_id required for stock pull", 400);
  const cursorKey = `stock_cursor:${warehouseId}`;
  const since = q.getMeta(db, cursorKey);
  const path = `/rest/v1/stock_items?select=variant_id,on_hand_qty,updated_at&warehouse_id=eq.${encodeURIComponent(warehouseId)}&limit=5000&order=updated_at.asc${since ? `&updated_at=gt.${encodeURIComponent(since)}` : ""}`;
  const rows = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s), path);
  const list = Array.isArray(rows) ? rows : [];
  transaction(db, () => {
    for (const r of list) setStock(db, tenantId, warehouseId, r.variant_id, r.on_hand_qty);
    const max = list.reduce((m, r) => (r.updated_at && r.updated_at > m ? r.updated_at : m), since || "");
    if (max) q.setMeta(db, cursorKey, max);
  });
  return { pulled: list.length, cursor: q.getMeta(db, cursorKey) };
}

async function rpc(cfg, db, name, payload) {
  return authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s), `/rest/v1/rpc/${name}`, { method: "POST", body: payload });
}

export async function pushOutbox(cfg, db) {
  const session = requireSession(db);
  const pending = db.prepare(`select * from sync_outbox where status in ('pending','error') order by created_at limit 100`).all();
  if (pending.length === 0) return { pushed: 0, results: [] };
  const events = pending.map((e) => ({ id: e.id, eventType: e.event_type, entityId: e.entity_id, payload: JSON.parse(e.payload_json || "{}") }));
  const results = [];
  const effectiveTenant = activeTenantId(db) || session.tenant_id;
  let capabilities = null;
  for (const ev of events) {
    try {
      let res = null;
      const payload = { ...ev.payload, tenant_id: effectiveTenant, idempotency_key: ev.id };
      if (payload.shift_id) payload.shift_id = resolveShiftId(db, payload.shift_id);
      if (ev.eventType === "pos.invoice.created") {
        res = await rpc(cfg, db, "pos_post_sale", { p: payload });
        db.prepare(`update local_sales set status='synced', synced_at=?, server_result_json=?, error=null where id=?`).run(nowIso(), JSON.stringify(res), ev.id);
      } else if (ev.eventType === "pos.shift.opened") {
        res = await rpc(cfg, db, "pos_open_shift", { p: payload });
        const serverShiftId = res?.shift_id || null;
        db.prepare(`update local_shifts set synced_at=?, error=null, server_shift_id=coalesce(?,server_shift_id) where id=?`).run(nowIso(), serverShiftId, ev.entityId);
        if (serverShiftId && q.getMeta(db, "active_shift_id") === ev.entityId) q.setMeta(db, "active_shift_server_id", serverShiftId);
      } else if (ev.eventType === "pos.shift.closed") {
        // ensure mapped shift id
        const mapped = resolveShiftId(db, ev.payload?.shift_id || ev.entityId);
        res = await rpc(cfg, db, "pos_close_shift", { p: { ...payload, shift_id: mapped } });
        db.prepare(`update local_shifts set synced_at=?, error=null where id=?`).run(nowIso(), ev.payload?.shift_id || ev.entityId);
      } else if (ev.eventType === "pos.return.created") {
        res = await rpc(cfg, db, "pos_create_return", { p: payload });
      } else if (ev.eventType === "module.row.upsert") {
        const moduleId = ev.payload?.moduleId;
        if (!moduleId || !effectiveTenant) throw new CloudError("بيانات الوحدة أو المستأجر غير مكتملة", 400);
        if (!capabilities) capabilities = await detectCapabilities(cfg, db);
        if (!canPushModule(moduleId, capabilities)) {
          const cap = (capabilities || []).find((c) => c.group === String(moduleId).split(".")[0]);
          const reason = cap?.reason || "القسم السحابي غير متاح — يبقى محليًا بالكامل";
          db.prepare(`update sync_outbox set status='skipped_local_only', last_error=?, last_attempt_at=? where id=?`).run(reason, nowIso(), ev.id);
          results.push({ id: ev.id, status: "skipped_local_only", reason });
          continue;
        }
        res = await pushModuleRow(cfg, db, { moduleId, row: ev.payload.row, tenantId: effectiveTenant });
        const localTable = moduleMapping(moduleId)?.localTable;
        if (localTable && ev.payload?.row?.id) {
          try { db.prepare(`update ${localTable} set local_dirty=0 where id=?`).run(ev.payload.row.id); } catch {}
        }
      } else if (ev.eventType === "hr.payroll.posted") {
        const reason = "حدث راتب محلي (لا يوجد RPC سحابي مطابق بعد — البيانات محفوظة محليًا)";
        db.prepare(`update sync_outbox set status='skipped_local_only', last_error=?, last_attempt_at=? where id=?`).run(reason, nowIso(), ev.id);
        results.push({ id: ev.id, status: "skipped_local_only", reason });
        continue;
      } else {
        const reason = "نوع حدث غير مدعوم سحابيًا (يبقى محفوظًا محليًا)";
        db.prepare(`update sync_outbox set status='skipped_unknown_type', last_error=?, last_attempt_at=? where id=?`).run(reason, nowIso(), ev.id);
        results.push({ id: ev.id, status: "skipped_unknown_type", reason });
        continue;
      }
      db.prepare(`update sync_outbox set status='synced', last_error=null, last_attempt_at=? where id=?`).run(nowIso(), ev.id);
      results.push({ id: ev.id, status: "synced", result: res });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/duplicate|already|idempot/i.test(msg)) {
        db.prepare(`update sync_outbox set status='synced', last_error=null, last_attempt_at=? where id=?`).run(nowIso(), ev.id);
        db.prepare(`update local_sales set status='synced', synced_at=?, error=null where id=?`).run(nowIso(), ev.id);
        results.push({ id: ev.id, status: "synced_duplicate" });
      } else if (/لا يوجد ربط سحابي آمن/.test(msg)) {
        db.prepare(`update sync_outbox set status='skipped_local_only', last_error=?, last_attempt_at=? where id=?`).run(msg, nowIso(), ev.id);
        results.push({ id: ev.id, status: "skipped_local_only", reason: msg });
      } else {
        markEvents(db, [ev.id], "error", msg);
        const conflictKey = `sync_error:${ev.eventType}:${ev.payload?.moduleId || "core"}`;
        const seen = db.prepare("select id from local_posted_events where event_key=?").get(conflictKey);
        if (!seen) {
          db.prepare(`insert into local_posted_events(id,event_key,event_type,source_type,source_id,created_at) values(?,?,?,?,?,?)`)
            .run(rid("posted"), conflictKey, "sync_error", ev.eventType, ev.payload?.moduleId || null, nowIso());
          addConflict(db, { kind: "sync_error", refId: ev.id, message: msg, details: { eventType: ev.eventType, moduleId: ev.payload?.moduleId || null, entityId: ev.entityId } });
        }
        results.push({ id: ev.id, status: "error", error: msg });
      }
    }
  }
  q.setMeta(db, "last_sync_at", nowIso());
  let audit = null;
  try { audit = await pushActivityToCloud(cfg, db, { deviceId: cfg.deviceId }); } catch (e) { audit = { error: e instanceof Error ? e.message : String(e) }; }
  return { pushed: pending.length, results, audit };
}
