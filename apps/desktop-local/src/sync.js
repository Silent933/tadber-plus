import crypto from "node:crypto";
import { q } from "./db.js";
import { authedFetch, isExpired, refreshSession, CloudError } from "./cloud.js";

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

export function upsertVariant(db, v) {
  db.prepare(`insert into local_variants(id,tenant_id,product_id,name,sku,barcode,unit_id,price,currency_code,is_active,updated_at)
    values(@id,@tenant_id,@product_id,@name,@sku,@barcode,@unit_id,@price,@currency_code,@is_active,@updated_at)
    on conflict(id) do update set name=excluded.name,sku=excluded.sku,barcode=excluded.barcode,unit_id=excluded.unit_id,price=excluded.price,currency_code=excluded.currency_code,is_active=excluded.is_active,updated_at=excluded.updated_at`)
    .run({
      id: v.id, tenant_id: v.tenant_id ?? null, product_id: v.product_id ?? null,
      name: v.name ?? v.variant_name ?? v.product_name ?? "", sku: v.sku ?? null,
      barcode: v.barcode ?? null, unit_id: v.base_unit_id ?? v.unit_id ?? null,
      price: v.price ?? v.default_price ?? null, currency_code: v.currency_code ?? null,
      is_active: v.is_active === false ? 0 : 1, updated_at: v.updated_at ?? new Date().toISOString(),
    });
}

export function setStock(db, tenantId, warehouseId, variantId, onHand) {
  db.prepare(`insert into local_stock(tenant_id,warehouse_id,variant_id,on_hand_qty,updated_at)
    values(?,?,?,?,?) on conflict(tenant_id,warehouse_id,variant_id) do update set on_hand_qty=excluded.on_hand_qty, updated_at=excluded.updated_at`)
    .run(tenantId, warehouseId, variantId, Number(onHand || 0), new Date().toISOString());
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
    .run(eventId, eventType, entityId, JSON.stringify(payload ?? {}), new Date().toISOString());
  return eventId;
}

function applyLocalStockDelta(db, tenantId, warehouseId, lines, sign) {
  const get = db.prepare(`select on_hand_qty from local_stock where tenant_id=? and warehouse_id=? and variant_id=?`);
  const up = db.prepare(`insert into local_stock(tenant_id,warehouse_id,variant_id,on_hand_qty,updated_at)
    values(?,?,?,?,?) on conflict(tenant_id,warehouse_id,variant_id) do update set on_hand_qty=excluded.on_hand_qty, updated_at=excluded.updated_at`);
  for (const line of lines) {
    const qty = Number(line.qty || 0);
    if (!line.variant_id || !qty) continue;
    const row = get.get(tenantId, warehouseId, line.variant_id);
    if (row == null) continue; // unknown stock locally: leave as unknown
    const next = Number(row.on_hand_qty) + sign * qty;
    up.run(tenantId, warehouseId, line.variant_id, next, new Date().toISOString());
    if (next < 0) {
      db.prepare(`insert into conflicts(id,kind,ref_id,message,details_json,created_at) values(?,?,?,?,?,?)`)
        .run(rid("conf"), "negative_stock", line.variant_id, "Local stock went negative (will be validated on sync)", JSON.stringify({ warehouse_id: warehouseId, variant_id: line.variant_id, on_hand: next }), new Date().toISOString());
    }
  }
}

export function createLocalSale(db, payload) {
  const id = payload.idempotency_key || rid("sale");
  const now = new Date().toISOString();
  const total = (payload.lines || []).reduce((s, l) => s + Number(l.qty || 0) * Number(l.unit_price || 0) - Number(l.discount_amount || 0) + Number(l.tax_amount || 0), 0);
  const enriched = { ...payload, idempotency_key: id, local_total: total };
  db.prepare(`insert into local_sales(id,tenant_id,branch_id,warehouse_id,shift_id,local_invoice_no,currency_code,exchange_rate,note,allow_negative,payload_json,status,created_at)
    values(?,?,?,?,?,?,?,?,?,?,?, 'pending',?)`)
    .run(id, payload.tenant_id ?? null, payload.branch_id ?? null, payload.warehouse_id ?? null, payload.shift_id ?? null,
      payload.local_invoice_no ?? null, payload.currency_code ?? "USD", payload.exchange_rate ?? 1, payload.note ?? null,
      payload.allow_negative ? 1 : 0, JSON.stringify(enriched), now);
  enqueueEvent(db, { id, eventType: "pos.invoice.created", entityId: id, payload: enriched });
  if (payload.warehouse_id) applyLocalStockDelta(db, payload.tenant_id, payload.warehouse_id, payload.lines || [], -1);
  return { id, status: "pending_local", total };
}

export function markEvents(db, ids, status, error) {
  const upd = db.prepare(`update sync_outbox set status=?, last_error=?, attempts=attempts+?, last_attempt_at=? where id=?`);
  const now = new Date().toISOString();
  for (const id of ids) upd.run(status, error ?? null, status === "error" ? 1 : 0, now, id);
}

export function syncStatus(db) {
  const pending = db.prepare(`select count(*) c from sync_outbox where status!='synced'`).get().c;
  const errors = db.prepare(`select count(*) c from sync_outbox where status='error'`).get().c;
  const conflicts = db.prepare(`select count(*) c from conflicts where resolved_at is null`).get().c;
  const lastSync = q.getMeta(db, "last_sync_at");
  return { pending, errors, conflicts, lastSync };
}

export async function pullCatalog(cfg, db) {
  const session = requireSession(db);
  const tenantId = session.tenant_id;
  // Pull active variants (limit for v1). Using RLS-scoped select.
  const variants = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s),
    `/rest/v1/product_variants?select=id,tenant_id,product_id,sku,barcode,base_unit_id,is_active,updated_at,products(name)&limit=2000`);
  const list = Array.isArray(variants) ? variants : [];
  const tx = db.transaction(() => {
    for (const v of list) upsertVariant(db, { ...v, name: v.products?.name ?? v.name ?? "", tenant_id: v.tenant_id || tenantId });
    q.setMeta(db, "last_pull_at", new Date().toISOString());
  });
  tx();
  // prices best-effort (table names vary by schema; ignore failure)
  try {
    const prices = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s),
      `/rest/v1/product_prices?select=variant_id,price,currency_code&limit=5000`);
    if (Array.isArray(prices)) {
      const upd = db.prepare(`update local_variants set price=?, currency_code=? where id=?`);
      const txp = db.transaction(() => { for (const p of prices) upd.run(p.price, p.currency_code ?? null, p.variant_id); });
      txp();
    }
  } catch { /* optional */ }
  return { pulled: list.length };
}

export async function pullStock(cfg, db, warehouseId) {
  const session = requireSession(db);
  const tenantId = session.tenant_id;
  if (!tenantId || !warehouseId) throw new CloudError("tenant_id and warehouse_id required for stock pull", 400);
  const rows = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s),
    `/rest/v1/stock_items?select=variant_id,on_hand_qty,updated_at&warehouse_id=eq.${encodeURIComponent(warehouseId)}&limit=5000`);
  const list = Array.isArray(rows) ? rows : [];
  const tx = db.transaction(() => { for (const r of list) setStock(db, tenantId, warehouseId, r.variant_id, r.on_hand_qty); });
  tx();
  return { pulled: list.length };
}

export async function pushOutbox(cfg, db) {
  const session = requireSession(db);
  const pending = db.prepare(`select * from sync_outbox where status!='synced' order by created_at limit 100`).all();
  if (pending.length === 0) return { pushed: 0, results: [] };
  const events = pending.map((e) => ({
    id: e.id, eventType: e.event_type, entityId: e.entity_id, payload: JSON.parse(e.payload_json || "{}"),
  }));
  const results = [];
  for (const ev of events) {
    if (ev.eventType === "pos.invoice.created") {
      try {
        const res = await authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s),
          "/rest/v1/rpc/pos_post_sale", { method: "POST", body: { p: { ...ev.payload, tenant_id: session.tenant_id, idempotency_key: ev.id } } });
        db.prepare(`update local_sales set status='synced', synced_at=?, server_result_json=?, error=null where id=?`)
          .run(new Date().toISOString(), JSON.stringify(res), ev.id);
        db.prepare(`update sync_outbox set status='synced', last_error=null, last_attempt_at=? where id=?`).run(new Date().toISOString(), ev.id);
        results.push({ id: ev.id, status: "synced" });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // duplicate/idempotent -> treat as synced
        if (/duplicate|already|idempot/i.test(msg)) {
          db.prepare(`update sync_outbox set status='synced', last_error=null, last_attempt_at=? where id=?`).run(new Date().toISOString(), ev.id);
          db.prepare(`update local_sales set status='synced', synced_at=?, error=null where id=?`).run(new Date().toISOString(), ev.id);
          results.push({ id: ev.id, status: "synced_duplicate" });
        } else {
          markEvents(db, [ev.id], "error", msg);
          results.push({ id: ev.id, status: "error", error: msg });
        }
      }
    } else {
      // generic: no-op for now (future: route by event type)
      db.prepare(`update sync_outbox set status='synced', last_error=null, last_attempt_at=? where id=?`).run(new Date().toISOString(), ev.id);
      results.push({ id: ev.id, status: "skipped_unknown_type" });
    }
  }
  q.setMeta(db, "last_sync_at", new Date().toISOString());
  return { pushed: pending.length, results };
}
