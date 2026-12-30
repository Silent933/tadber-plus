import { q, transaction } from "./db.js";
import { getSession, saveSession } from "./sync.js";
import { authedFetch, CloudError } from "./cloud.js";
import { resolveVariantPrice } from "./pricing.js";
import { buildReports } from "./reports.js";
import { logActivity } from "./audit.js";
import { recordLocalSale } from "./links.js";

const nowIso = () => new Date().toISOString();
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

async function authed(cfg, db, path, opts = {}) {
  const session = getSession(db);
  if (!session?.access_token) throw new CloudError("Cloud session required (manager login).", 401);
  return authedFetch(cfg, () => getSession(db), (s) => saveSession(db, s), path, opts);
}

export function buildCatalogSnapshot(db, { tenantId, targetCurrency }) {
  const currency = (targetCurrency || q.getMeta(db, "currency_code") || "SYP").toUpperCase();
  const variants = db.prepare(`select * from local_variants where is_active=1 order by name`).all();
  const stockRows = db.prepare(`select variant_id, coalesce(sum(on_hand_qty),0) as qty from local_stock group by variant_id`).all();
  const stockMap = new Map(stockRows.map(r => [r.variant_id, num(r.qty)]));
  const items = [];
  for (const v of variants) {
    const resolved = resolveVariantPrice(db, v, { targetCurrency: currency, quantity: 1 });
    // Skip items that cannot be priced (e.g. missing FX rate) but keep fixed/no-price items with 0.
    const price = resolved.ok ? num(resolved.unit_price) : (String(v.pricing_mode||'fixed') === 'fx' ? null : num(v.price));
    if (price === null) continue;
    items.push({
      id: v.id,
      tenant_id: tenantId || null,
      variant_id: v.id,
      sku: v.sku || null,
      barcode: v.barcode || null,
      name: v.name || v.product_name || v.sku || v.id,
      price: Math.round(price * 100) / 100,
      currency_code: currency,
      image_url: v.image_url || null,
      available_qty: Math.max(0, stockMap.get(v.id) ?? 0),
      is_active: v.is_active ? true : false,
      updated_at: nowIso(),
      published_at: nowIso(),
    });
  }
  return { items, currency_code: currency, count: items.length };
}

export async function publishStoreSnapshot(cfg, db, actor) {
  const tenantId = q.getMeta(db, "tenant_id") || actor?.tenant_id || null;
  const { items, currency_code } = buildCatalogSnapshot(db, { tenantId, targetCurrency: q.getMeta(db, "currency_code") || "SYP" });
  // Upsert in small batches to keep payload light.
  const batchSize = 100;
  let upserted = 0;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    await authed(cfg, db, "/rest/v1/store_catalog_snapshot?on_conflict=id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: batch,
    });
    upserted += batch.length;
  }
  // publish report snapshot (small KPI payload)
  const report = buildReports(db, {});
  const reportPayload = {
    id: tenantId || "default",
    tenant_id: tenantId || null,
    payload_json: {
      generated_at: report.generated_at,
      range: report.range,
      currency_code: report.currency_code,
      kpis: report.kpis,
      charts: { sales_by_day: report.charts.sales_by_day.slice(-14), top_products: report.charts.top_products.slice(0,5) },
      tables: { low_stock: report.tables.low_stock.slice(0,10), recent_sales: report.tables.recent_sales.slice(0,10) },
      consistency: report.consistency,
    },
    published_at: nowIso(),
    published_by: actor?.name || actor?.id || null,
  };
  await authed(cfg, db, "/rest/v1/store_reports_snapshot?on_conflict=id", {
    method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: reportPayload,
  });

  logActivity(db, actor, "store.snapshot.published", "store_catalog_snapshot", tenantId || "default", { count: upserted, currency_code });
  return { ok: true, published: upserted, currency_code, report_published: true };
}

export async function pullWebOrders(cfg, db, actor) {
  const tenantId = q.getMeta(db, "tenant_id") || actor?.tenant_id || null;
  const params = new URLSearchParams();
  params.set("select", "id,tenant_id,source,status,customer_name,customer_phone,customer_address,note,currency_code,total,idempotency_key,created_at");
  params.set("status", "eq.new");
  params.set("order", "created_at.asc");
  params.set("limit", "50");
  const orders = await authed(cfg, db, `/rest/v1/store_orders?${params.toString()}`);
  const list = Array.isArray(orders) ? orders : [];
  let imported = 0;
  for (const o of list) {
    const exists = db.prepare("select id from local_web_orders where id=?").get(o.id);
    if (exists) continue;
    const lines = await authed(cfg, db, `/rest/v1/store_order_lines?select=id,order_id,variant_id,sku,barcode,name,qty,unit_price,line_total&order_id=eq.${encodeURIComponent(o.id)}`);
    const lineList = Array.isArray(lines) ? lines : [];
    transaction(db, () => {
      db.prepare(`insert into local_web_orders(id,tenant_id,source,status,customer_name,customer_phone,customer_address,note,currency_code,total,payload_json,created_at,pulled_at)
        values(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        o.id, o.tenant_id || tenantId, o.source || "web_pwa", "new", o.customer_name, o.customer_phone, o.customer_address || null, o.note || null,
        o.currency_code || "SYP", num(o.total), JSON.stringify(o), o.created_at || nowIso(), nowIso()
      );
      const ins = db.prepare(`insert into local_web_order_lines(id,order_id,variant_id,sku,barcode,name,qty,unit_price,line_total) values(?,?,?,?,?,?,?,?,?)`);
      for (const l of lineList) ins.run(l.id, o.id, l.variant_id || null, l.sku || null, l.barcode || null, l.name || null, num(l.qty), num(l.unit_price), num(l.line_total));
    });
    // mark cloud as pulled (best effort; local is source of processing)
    try {
      await authed(cfg, db, `/rest/v1/store_orders?id=eq.${encodeURIComponent(o.id)}`, {
        method: "PATCH", prefer: "return=minimal",
        body: { status: "pulled", pulled_at: nowIso(), pulled_by: actor?.name || actor?.id || null },
      });
    } catch {}
    imported++;
  }
  if (imported > 0) logActivity(db, actor, "store.orders.pulled", "local_web_orders", null, { imported, checked: list.length });
  return { ok: true, imported, checked: list.length };
}

export function listLocalWebOrders(db, { limit = 100 } = {}) {
  try {
    const orders = db.prepare(`select * from local_web_orders order by created_at desc limit ?`).all(limit);
    return orders.map((o) => {
      const lines = db.prepare(`select * from local_web_order_lines where order_id=?`).all(o.id);
      return { ...o, lines };
    });
  } catch { return []; }
}

// Process a pulled web order into a local POS sale (idempotent by order id). This updates local stock/accounting/reports via recordLocalSale.
// Stock: web reservation already reduced published snapshot availability; local stock is decremented here as the real sale (so publish snapshot after processing).
export function processWebOrderToLocalSale(db, orderId, actor) {
  const order = db.prepare("select * from local_web_orders where id=?").get(orderId);
  if (!order) throw new CloudError("Web order not found", 404);
  if (order.local_sale_id) {
    return { ok: true, duplicate: true, local_sale_id: order.local_sale_id, order_id: orderId };
  }
  const lines = db.prepare("select * from local_web_order_lines where order_id=?").all(orderId);
  if (!lines.length) throw new CloudError("Web order has no lines", 400);
  const currency = order.currency_code || q.getMeta(db, "currency_code") || "SYP";
  const warehouseId = q.getMeta(db, "warehouse_id")
    || db.prepare("select id from local_warehouses where is_default=1 and is_active=1 order by updated_at desc limit 1").get()?.id
    || db.prepare("select warehouse_id from local_stock where on_hand_qty<>0 order by updated_at desc limit 1").get()?.warehouse_id
    || db.prepare("select id from local_warehouses where is_active=1 order by updated_at desc limit 1").get()?.id
    || null;
  const payload = {
    idempotency_key: `web_order:${orderId}`,
    currency_code: currency,
    customer_name: order.customer_name || null,
    note: `Web order ${orderId} ${order.customer_phone || ""}`.trim(),
    warehouse_id: warehouseId,
    branch_id: q.getMeta(db, "branch_id") || null,
    terminal_id: q.getMeta(db, "terminal_id") || null,
    lines: lines.map((l) => ({
      variant_id: l.variant_id,
      name: l.name || l.sku || l.barcode || l.variant_id,
      qty: num(l.qty),
      unit_price: num(l.unit_price),
      discount_amount: 0,
      tax_amount: 0,
    })),
    payments: [{ method_name: "web", amount: num(order.total) }],
    source: "web_pwa",
    web_order_id: orderId,
  };
  const tenantId = q.getMeta(db, "tenant_id") || actor?.tenant_id || null;
  const result = transaction(db, () => {
    const sale = recordLocalSale(db, { ...payload, tenant_id: tenantId }, actor, tenantId);
    db.prepare("update local_web_orders set status='processed', processed_at=?, local_sale_id=? where id=?").run(nowIso(), sale.id, orderId);
    return sale;
  });
  logActivity(db, actor, "store.order.processed", "local_web_orders", orderId, { local_sale_id: result.id, total: order.total });
  return { ok: true, order_id: orderId, local_sale_id: result.id, ...result };
}

