import crypto from "node:crypto";
import { q, transaction } from "./db.js";
import { authedFetch, CloudError } from "./cloud.js";
import { logActivity, pushActivityToCloud } from "./audit.js";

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
  db.prepare(`insert into local_variants(id,tenant_id,product_id,name,sku,barcode,unit_id,price,currency_code,is_active,updated_at)
    values(@id,@tenant_id,@product_id,@name,@sku,@barcode,@unit_id,@price,@currency_code,@is_active,@updated_at)
    on conflict(id) do update set name=excluded.name,sku=excluded.sku,barcode=excluded.barcode,unit_id=excluded.unit_id,price=coalesce(excluded.price,local_variants.price),currency_code=coalesce(excluded.currency_code,local_variants.currency_code),is_active=excluded.is_active,updated_at=excluded.updated_at`)
    .run({
      id: v.id, tenant_id: v.tenant_id ?? null, product_id: v.product_id ?? null,
      name: v.name ?? v.variant_name ?? v.product_name ?? "", sku: v.sku ?? null,
      barcode: v.barcode ?? null, unit_id: v.base_unit_id ?? v.unit_id ?? null,
      price: v.price ?? v.default_price ?? null, currency_code: v.currency_code ?? null,
      is_active: v.is_active === false ? 0 : 1, updated_at: v.updated_at ?? nowIso(),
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
  const eventId = id || rid("evt");
  db.prepare(`insert or ignore into sync_outbox(id,event_type,entity_id,payload_json,created_at,status) values(?,?,?,?,?, 'pending')`)
    .run(eventId, eventType, entityId, JSON.stringify(payload ?? {}), nowIso());
  return eventId;
}

function addConflict(db, { kind, refId, message, details }) {
  db.prepare(`insert into conflicts(id,kind,ref_id,message,details_json,created_at) values(?,?,?,?,?,?)`)
    .run(rid("conf"), kind, refId ?? null, message, JSON.stringify(details ?? {}), nowIso());
}

function applyLocalStockDelta(db, tenantId, warehouseId, lines, sign) {
  const get = db.prepare(`select on_hand_qty from local_stock where tenant_id=? and warehouse_id=? and variant_id=?`);
  const up = db.prepare(`insert into local_stock(tenant_id,warehouse_id,variant_id,on_hand_qty,updated_at)
    values(?,?,?,?,?) on conflict(tenant_id,warehouse_id,variant_id) do update set on_hand_qty=excluded.on_hand_qty, updated_at=excluded.updated_at`);
  for (const line of lines) {
    const qty = Number(line.qty || 0);
    if (!line.variant_id || !qty) continue;
    const row = get.get(tenantId, warehouseId, line.variant_id);
    if (row == null) continue;
    const next = Number(row.on_hand_qty) + sign * qty;
    up.run(tenantId, warehouseId, line.variant_id, next, nowIso());
    if (next < 0) addConflict(db, { kind: "negative_stock", refId: line.variant_id, message: "Local stock went negative (will be validated on sync)", details: { warehouse_id: warehouseId, variant_id: line.variant_id, on_hand: next } });
  }
}

function resolveShiftId(db, shiftId) {
  if (!shiftId) return null;
  const row = db.prepare(`select server_shift_id from local_shifts where id=?`).get(shiftId);
  return row?.server_shift_id || shiftId;
}

export function createLocalSale(db, payload, actor = null) {
  const id = payload.idempotency_key || rid("sale");
  const total = (payload.lines || []).reduce((s, l) => s + Number(l.qty || 0) * Number(l.unit_price || 0) - Number(l.discount_amount || 0) + Number(l.tax_amount || 0), 0);
  const enriched = { ...payload, idempotency_key: id, local_total: total };
  const tenantId = payload.tenant_id ?? activeTenantId(db);
  db.prepare(`insert into local_sales(id,tenant_id,branch_id,warehouse_id,shift_id,local_invoice_no,currency_code,exchange_rate,note,allow_negative,payload_json,status,created_at)
    values(?,?,?,?,?,?,?,?,?,?,?, 'pending',?)`)
    .run(id, tenantId, payload.branch_id ?? null, payload.warehouse_id ?? null, payload.shift_id ?? null,
      payload.local_invoice_no ?? null, payload.currency_code ?? "USD", payload.exchange_rate ?? 1, payload.note ?? null,
      payload.allow_negative ? 1 : 0, JSON.stringify(enriched), nowIso());
  enqueueEvent(db, { id, eventType: "pos.invoice.created", entityId: id, payload: { ...enriched, tenant_id: tenantId } });
  if (payload.warehouse_id) applyLocalStockDelta(db, tenantId, payload.warehouse_id, payload.lines || [], -1);
  logActivity(db, actor, "pos.sale.created", "local_sales", id, {
    total, currency_code: payload.currency_code || "USD", local_invoice_no: payload.local_invoice_no || null,
    lines: (payload.lines || []).length, after: { local_total: total, status: "pending_local" },
  });
  return { id, status: "pending_local", total };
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
  const pending = db.prepare(`select count(*) c from sync_outbox where status!='synced'`).get().c;
  const errors = db.prepare(`select count(*) c from sync_outbox where status='error'`).get().c;
  const conflicts = db.prepare(`select count(*) c from conflicts where resolved_at is null`).get().c;
  const lastSync = q.getMeta(db, "last_sync_at");
  const lastPull = q.getMeta(db, "last_pull_at");
  const activeShiftId = q.getMeta(db, "active_shift_id") || null;
  return { pending, errors, conflicts, lastSync, lastPull, activeShiftId };
}

export async function pullCatalog(cfg, db) {
  requireSession(db);
  const tenantId = activeTenantId(db);
  const since = q.getMeta(db, "catalog_cursor");
  const base = `/rest/v1/product_variants?select=id,tenant_id,product_id,sku,barcode,base_unit_id,is_active,updated_at,products(name)&limit=2000&order=updated_at.asc`;
  const path = since ? `${base}&updated_at=gt.${encodeURIComponent(since)}` : base;
  const variants = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s), path);
  const list = Array.isArray(variants) ? variants : [];
  transaction(db, () => {
    for (const v of list) upsertVariant(db, { ...v, name: v.products?.name ?? v.name ?? "", tenant_id: v.tenant_id || tenantId });
    const max = list.reduce((m, v) => (v.updated_at && v.updated_at > m ? v.updated_at : m), since || "");
    if (max) q.setMeta(db, "catalog_cursor", max);
    q.setMeta(db, "last_pull_at", nowIso());
  });
  try {
    const priceCursor = q.getMeta(db, "price_cursor");
    const prices = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s),
      `/rest/v1/product_prices?select=variant_id,price,currency_code,updated_at&limit=5000&order=updated_at.asc${priceCursor ? `&updated_at=gt.${encodeURIComponent(priceCursor)}` : ""}`);
    if (Array.isArray(prices) && prices.length) {
      const upd = db.prepare(`update local_variants set price=?, currency_code=? where id=?`);
      transaction(db, () => {
        for (const p of prices) upd.run(p.price, p.currency_code ?? null, p.variant_id);
        const max = prices.reduce((m, p) => (p.updated_at && p.updated_at > m ? p.updated_at : m), priceCursor || "");
        if (max) q.setMeta(db, "price_cursor", max);
      });
    }
  } catch { /* optional */ }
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
  const pending = db.prepare(`select * from sync_outbox where status!='synced' order by created_at limit 100`).all();
  if (pending.length === 0) return { pushed: 0, results: [] };
  const events = pending.map((e) => ({ id: e.id, eventType: e.event_type, entityId: e.entity_id, payload: JSON.parse(e.payload_json || "{}") }));
  const results = [];
  const effectiveTenant = activeTenantId(db) || session.tenant_id;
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
      } else {
        db.prepare(`update sync_outbox set status='synced', last_error='skipped_unknown_type', last_attempt_at=? where id=?`).run(nowIso(), ev.id);
        results.push({ id: ev.id, status: "skipped_unknown_type" });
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
      } else {
        markEvents(db, [ev.id], "error", msg);
        addConflict(db, { kind: "sync_error", refId: ev.id, message: msg, details: { eventType: ev.eventType, entityId: ev.entityId } });
        results.push({ id: ev.id, status: "error", error: msg });
      }
    }
  }
  q.setMeta(db, "last_sync_at", nowIso());
  let audit = null;
  try { audit = await pushActivityToCloud(cfg, db, { deviceId: cfg.deviceId }); } catch (e) { audit = { error: e instanceof Error ? e.message : String(e) }; }
  return { pushed: pending.length, results, audit };
}
