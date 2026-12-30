import crypto from "node:crypto";
import { logActivity } from "./audit.js";
import { getConfig } from "./config.js";
import { resolveVariantPrice, pricingSnapshotForLine } from "./pricing.js";

const nowIso = () => new Date().toISOString();
const rid = (p) => `${p}_${crypto.randomUUID()}`;
const num = (v) => Number(v ?? 0) || 0;

// A closed accounting period (status='closed', inclusive ISO dates) blocks further postings.
export function closedAccountingPeriod(db, tenantId, day) {
  const d = String(day || nowIso().slice(0, 10)).slice(0, 10);
  if (!d) return null;
  try {
    return db.prepare(`select * from local_accounting_periods
      where status='closed' and (tenant_id=? or tenant_id is null)
        and start_date<=? and end_date>=?
      order by start_date desc limit 1`).get(tenantId || null, d, d) || null;
  } catch { return null; }
}

/**
 * Additive-only schema for cross-module links.
 * Never modifies existing POS/activation/auth tables.
 */
export function ensureLinkSchema(db) {
  db.exec(`
    create table if not exists local_posted_events(
      id text primary key,
      event_key text not null unique,
      event_type text,
      source_type text,
      source_id text,
      journal_entry_id text,
      created_at text not null
    )
  `);
  for (const sql of [
    "alter table local_journal_entries add column source_type text",
    "alter table local_journal_entries add column source_id text",
    "alter table local_notification_jobs add column event_type text",
    "alter table local_notification_jobs add column source_type text",
    "alter table local_notification_jobs add column source_id text",
    "alter table local_hr_payroll_runs add column advances_total numeric default 0",
    "alter table local_hr_payroll_runs add column currency_code text",
    "alter table local_hr_payroll_runs add column journal_entry_id text",
    "alter table local_hr_payroll_runs add column voucher_id text",
    "alter table local_auto_posting_rules add column source_type text",
    "alter table local_auto_posting_rules add column currency_code text",
    "alter table local_notification_templates add column event_type text",
    "alter table local_notification_jobs add column idempotency_key text",
    "alter table local_journal_entries add column debit_account_id text",
    "alter table local_journal_entries add column credit_account_id text",
    "alter table local_journal_entries add column currency_code text",
    "alter table local_journal_entries add column auto_posted integer default 0",
    "alter table local_vouchers add column source_type text",
    "alter table local_vouchers add column source_id text",
    "alter table local_vouchers add column currency_code text",
    "alter table local_hr_advances add column deducted_amount numeric default 0",
    "alter table local_hr_advances add column payroll_run_id text",
    "alter table local_crm_quotes add column converted_sale_id text",
    "alter table local_crm_quotes add column converted_at text",
    "alter table local_stock add column low_stock_alerted integer default 0",
    "alter table local_stock add column last_alert_at text",
    "alter table local_crm_activities add column entity_type text",
    "alter table local_crm_activities add column entity_id text",
  ]) { try { db.exec(sql); } catch {} }
  try {
    db.exec(`create unique index if not exists uq_local_posted_events_key on local_posted_events(coalesce(tenant_id,''), event_key)`);
    db.exec(`create unique index if not exists uq_local_notification_jobs_idem on local_notification_jobs(coalesce(tenant_id,''), idempotency_key) where idempotency_key is not null`);
    db.exec(`create unique index if not exists uq_local_journal_source on local_journal_entries(coalesce(tenant_id,''), source_type, source_id) where source_type is not null and source_id is not null`);
  } catch {}
}

function markPosted(db, { eventKey, eventType, sourceType, sourceId, journalEntryId = null }) {
  const exists = db.prepare("select id from local_posted_events where event_key=?").get(eventKey);
  if (exists) return false;
  db.prepare(`insert into local_posted_events(id,event_key,event_type,source_type,source_id,journal_entry_id,created_at)
    values(?,?,?,?,?,?,?)`).run(rid("posted"), eventKey, eventType, sourceType, sourceId, journalEntryId, nowIso());
  return true;
}

/**
 * Posts an automatic local journal entry when an active auto-posting rule matches.
 * Idempotent per (triggerType, sourceType, sourceId, rule.id).
 */
export function postAccountingForEvent(db, actor, tenantId, { triggerType, sourceType, sourceId, amount, description, entryDate, currencyCode = null }) {
  let rule = null;
  try {
    rule = db.prepare(`select * from local_auto_posting_rules
      where trigger_type=? and is_active=1
      order by coalesce(updated_at,created_at) desc, id desc limit 1`).get(triggerType);
  } catch { return []; }
  if (!rule) return [];
  if (rule.currency_code && currencyCode && String(rule.currency_code).toUpperCase() !== String(currencyCode).toUpperCase()) return [];
  const closed = closedAccountingPeriod(db, tenantId, entryDate);
  if (closed) {
    logActivity(db, actor, "accounting.auto_posting.skipped_closed_period", "local_accounting_periods", closed.id,
      { trigger_type: triggerType, source_type: sourceType, source_id: sourceId, period: closed.name });
    return [];
  }
  const eventKey = `accounting:${triggerType}:${sourceType}:${sourceId}:${rule.id}`;
  if (!markPosted(db, { eventKey, eventType: triggerType, sourceType, sourceId })) return [];
  const debit = db.prepare("select id, name from local_accounts where id=? and is_active=1").get(rule.debit_account_id);
  const credit = db.prepare("select id, name from local_accounts where id=? and is_active=1").get(rule.credit_account_id);
  const value = Math.round(num(amount) * 100) / 100;
  if (!debit || !credit || debit.id === credit.id || value <= 0) {
    db.prepare("delete from local_posted_events where event_key=?").run(eventKey);
    return [];
  }
  const id = rid("journal");
  const no = `AUTO-${sourceId ? String(sourceId).slice(-8) : Date.now().toString().slice(-8)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  db.prepare(`insert into local_journal_entries
    (id,tenant_id,no,entry_date,debit,credit,description,status,source_type,source_id,
     debit_account_id,credit_account_id,currency_code,auto_posted,created_at,updated_at)
    values(?,?,?,?,?,?,?,'posted',?,?,?,?,?,1,?,?)`)
    .run(id, tenantId, no, entryDate || nowIso().slice(0, 10), value, value,
      description || `ترحيل تلقائي: ${triggerType}`, sourceType, sourceId,
      debit.id, credit.id, currencyCode || null, nowIso(), nowIso());
  const ts = nowIso();
  db.prepare("update local_accounts set balance=coalesce(balance,0)+?, updated_at=? where id=?").run(value, ts, debit.id);
  db.prepare("update local_accounts set balance=coalesce(balance,0)-?, updated_at=? where id=?").run(value, ts, credit.id);
  db.prepare("update local_posted_events set journal_entry_id=? where event_key=?").run(id, eventKey);
  logActivity(db, actor, "accounting.auto_posting.posted", "local_journal_entries", id,
    { trigger_type: triggerType, source_type: sourceType, source_id: sourceId, event_key: eventKey,
      amount: value, currency_code: currencyCode || null, debit: debit.name, credit: credit.name, auto: true });
  return [{ id, no, amount: value }];
}

/**
 * Enqueues local notification jobs from active templates/subscriptions.
 * No external provider calls; delivery stays in local_notification_jobs / logs.
 */
export function enqueueNotificationForEvent(db, { eventType, recipient = null, channel = null, templateCode = null, note = null, sourceType = null, sourceId = null }) {
  let templates = [];
  try {
    if (templateCode) {
      templates = db.prepare("select * from local_notification_templates where code=? and is_active=1").all(templateCode);
    } else {
      const alias = eventType === "pos.sale" ? "sale_receipt" : null;
      templates = db.prepare(`select * from local_notification_templates
        where is_active=1 and (event_type=? or code=? or code='*'${alias ? " or lower(code)=?" : ""})`)
        .all(...(alias ? [eventType, eventType, alias] : [eventType, eventType]));
    }
  } catch { return []; }
  if (!templates.length) return [];

  let subscribers = [];
  try { subscribers = db.prepare("select * from local_notification_subscriptions where is_active=1").all(); } catch {}

  const targets = [];
  let matching = subscribers.filter((s) => !s.event_type || s.event_type === eventType || s.event_type === "*");
  // System alerts (low stock) reach any active subscriber even if no dedicated subscription exists.
  if (!matching.length && eventType === "inventory.low_stock") matching = subscribers;
  if (matching.length) {
    for (const s of matching) targets.push({ recipient: s.contact, channel: s.channel || channel });
  } else if (recipient) {
    targets.push({ recipient, channel });
  }
  if (!targets.length) return [];

  const created = [];
  for (const template of templates) {
    for (const t of targets) {
      if (!t.recipient) continue;
      const eventKey = `notify:${eventType}:${sourceType}:${sourceId}:${template.code}:${t.recipient}`;
      const idem = `notification:${eventType}:${sourceType || "event"}:${sourceId || "none"}:${template.code}:${t.recipient}`;
      const inserted = db.prepare(`insert or ignore into local_notification_jobs
        (id,tenant_id,template_code,recipient,channel,status,note,event_type,source_type,source_id,idempotency_key,created_at,updated_at)
        values(?,?,?,?,?,'queued',?,?,?,?,?,?,?)`)
        .run(rid("njob"), null, template.code, String(t.recipient), t.channel || template.channel || "whatsapp",
          typeof note === "string" ? note : String(template.body || ""), eventType, sourceType, sourceId, idem, nowIso(), nowIso());
      if (inserted.changes) created.push({ id: idem, template_code: template.code, recipient: t.recipient });
    }
  }
  return created;
}

/**
 * Adds an event to the outbox for optional cloud sync of local module rows.
 * Uses the same sync_outbox table as POS events; no import cycle with sync.js.
 */
export function enqueueModuleSyncEvent(db, { moduleId, op, row, tenantId = null }) {
  const cfg = getConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !row?.id) return null;
  const id = `mod_sync:${moduleId}:${op}:${String(row.id)}`;
  const payload = { moduleId, op, row: { ...row, ...(tenantId ? { tenant_id: tenantId } : {}) } };
  db.prepare(`insert into sync_outbox(id,event_type,entity_id,payload_json,created_at,status)
    values(?,'module.row.upsert',?,?,?,'pending')
    on conflict(id) do update set payload_json=excluded.payload_json, status='pending', attempts=0, last_error=null`)
    .run(id, String(row.id), JSON.stringify(payload), nowIso());
  return id;
}

/** FIFO consumption of batches by expiry date; returns quantity not covered by batches. */
export function consumeStockBatches(db, { warehouseId, variantId, qty }) {
  let remaining = num(qty);
  if (remaining <= 0) return 0;
  let batches = [];
  try {
    batches = db.prepare(`select * from local_stock_batches
      where warehouse_id=? and variant_id=? and coalesce(qty,0)>0
      order by case when expiry_date is null or expiry_date='' then 1 else 0 end, expiry_date asc, created_at asc`)
      .all(warehouseId, variantId);
  } catch { return remaining; }
  for (const b of batches) {
    if (remaining <= 0) break;
    const take = Math.min(num(b.qty), remaining);
    db.prepare("update local_stock_batches set qty=?, updated_at=? where id=?").run(num(b.qty) - take, nowIso(), b.id);
    remaining -= take;
  }
  return remaining;
}

export function enqueueOutboxEvent(db, { id, eventType, entityId, payload }) {
  const eventId = id || rid("evt");
  db.prepare(`insert or ignore into sync_outbox(id,event_type,entity_id,payload_json,created_at,status) values(?,?,?,?,?,'pending')`)
    .run(eventId, eventType, entityId, JSON.stringify(payload ?? {}), nowIso());
  return eventId;
}

/** Applies a signed stock delta (+/-) and keeps batches/movements/low-stock conflicts consistent. */
export function applyStockDelta(db, tenantId, warehouseId, lines, sign) {
  const get = db.prepare(`select on_hand_qty from local_stock where tenant_id=? and warehouse_id=? and variant_id=?`);
  const up = db.prepare(`insert into local_stock(tenant_id,warehouse_id,variant_id,on_hand_qty,local_dirty,updated_at)
    values(?,?,?,?,1,?) on conflict(tenant_id,warehouse_id,variant_id)
    do update set on_hand_qty=excluded.on_hand_qty, local_dirty=1, updated_at=excluded.updated_at`);
  for (const line of lines || []) {
    const qty = Number(line.qty || 0);
    if (!line.variant_id || !qty) continue;
    const row = get.get(tenantId, warehouseId, line.variant_id);
    const next = Number(row?.on_hand_qty || 0) + sign * qty;
    up.run(tenantId, warehouseId, line.variant_id, next, nowIso());
    db.prepare(`insert into local_stock_movements
      (id,tenant_id,warehouse_id,variant_id,movement_type,qty,reference_type,reference_id,occurred_at,created_at)
      values(?,?,?,?,?,?,?,?,?,?)`)
      .run(rid("mov"), tenantId, warehouseId, line.variant_id, sign < 0 ? "sale_out" : "sale_in",
        Math.abs(qty), line.reference_type || null, line.reference_id || null, nowIso(), nowIso());
    if (sign < 0) consumeStockBatches(db, { warehouseId, variantId: line.variant_id, qty });
    if (next < 0) {
      const exists = db.prepare("select id from conflicts where kind='negative_stock' and ref_id=? and resolved_at is null limit 1").get(line.variant_id);
      if (!exists) {
        db.prepare(`insert into conflicts(id,kind,ref_id,message,details_json,created_at) values(?,?,?,?,?,?)`)
          .run(rid("conf"), "negative_stock", line.variant_id,
            "انخفض رصيد مخزون محلي إلى سالب (يُتحقق منه عند المزامنة)",
            JSON.stringify({ warehouse_id: warehouseId, variant_id: line.variant_id, on_hand: next }), nowIso());
      }
    }
    if (sign < 0) {
      const variant = db.prepare("select name, min_qty from local_variants where id=?").get(line.variant_id);
      const minQty = num(variant?.min_qty);
      if (variant && minQty > 0 && next < minQty && Number(row?.on_hand_qty || 0) >= minQty) {
        const alertKey = `low_stock:${warehouseId}:${line.variant_id}:${nowIso().slice(0, 10)}`;
        db.prepare(`update local_stock set low_stock_alerted=1, last_alert_at=? where tenant_id=? and warehouse_id=? and variant_id=?`)
          .run(nowIso(), tenantId, warehouseId, line.variant_id);
        if (markPosted(db, { eventKey: alertKey, eventType: "inventory.low_stock", sourceType: "local_stock", sourceId: `${warehouseId}:${line.variant_id}` })) {
          enqueueNotificationForEvent(db, {
            eventType: "inventory.low_stock", sourceType: "local_stock", sourceId: alertKey,
            note: `الصنف ${variant.name} وصل إلى ${next} (الحد الأدنى ${minQty})`,
          });
        }
      }
    }
  }
}

/**
 * Single entry point for recording a local sale (POS or CRM quote conversion).
 * Call inside a transaction; idempotent by id / idempotency_key.
 */
export function recordLocalSale(db, payload, actor, tenantId) {
  const id = payload.idempotency_key || rid("sale");
  const existing = db.prepare("select * from local_sales where id=?").get(id);
  if (existing) {
    const total = num(JSON.parse(existing.payload_json || "{}")?.local_total);
    return { id, status: "pending_local", total, duplicate: true };
  }

  const targetCurrency = String(payload.currency_code || db.prepare("select value from meta where key='currency_code'").get()?.value || "SYP").trim().toUpperCase() || "SYP";
  const linesIn = Array.isArray(payload.lines) ? payload.lines : [];
  const pricedLines = [];
  for (const line of linesIn) {
    const variant = line.variant_id ? db.prepare("select * from local_variants where id=?").get(line.variant_id) : null;
    const qty = Math.max(0, num(line.qty));
    const discount = num(line.discount_amount);
    const tax = num(line.tax_amount);
    let unitPrice = num(line.unit_price);
    let priceSnapshot = line.price_snapshot || null;

    // Dynamic pricing:
    // - FX-linked items: ALWAYS recompute at sale time so exchange-rate changes apply automatically.
    // - Fixed/configured items: compute from engine when no trusted snapshot is needed.
    // - Legacy rows with no pricing config: keep caller-provided unit_price.
    // - Explicit snapshot with pricing_mode 'fixed'/'fixed_fx' is trusted (supports web/API orders).
    if (variant) {
      const mode = String(variant.pricing_mode || 'fixed').toLowerCase() === 'fx' ? 'fx' : 'fixed';
      const hasPricingConfig = mode === 'fx'
        || (variant.fx_price != null && Number(variant.fx_price) > 0)
        || (variant.rounding_rule != null && String(variant.rounding_rule) !== '')
        || (variant.price != null && Number(variant.price) > 0);

      if (mode === 'fx') {
        const resolved = resolveVariantPrice(db, variant, { targetCurrency, quantity: qty });
        if (!resolved.ok) throw new Error(resolved.error || "تعذر احتساب سعر الصنف");
        unitPrice = num(resolved.unit_price);
        priceSnapshot = pricingSnapshotForLine(variant, resolved);
      } else if (priceSnapshot && priceSnapshot.unit_price_final != null && String(priceSnapshot.pricing_mode || '').startsWith('fixed')) {
        // Trusted fixed snapshot (e.g. web checkout locked quote) — preserve historical price.
        unitPrice = num(priceSnapshot.unit_price_final);
      } else if (hasPricingConfig) {
        const resolved = resolveVariantPrice(db, variant, { targetCurrency, quantity: qty });
        if (resolved.ok) {
          unitPrice = num(resolved.unit_price);
          priceSnapshot = pricingSnapshotForLine(variant, resolved);
        }
      }
      // else legacy no-config variant: keep provided unit_price
    } else if (priceSnapshot && priceSnapshot.unit_price_final != null) {
      unitPrice = num(priceSnapshot.unit_price_final);
    }

    pricedLines.push({
      ...line,
      qty,
      unit_price: unitPrice,
      discount_amount: discount,
      tax_amount: tax,
      ...(priceSnapshot ? { price_snapshot: priceSnapshot } : {}),
    });
  }

  const total = pricedLines.reduce((s, l) => s + num(l.qty) * num(l.unit_price) - num(l.discount_amount) + num(l.tax_amount), 0);
  const enriched = { ...payload, idempotency_key: id, local_total: total, currency_code: targetCurrency, lines: pricedLines };
  db.prepare(`insert into local_sales(id,tenant_id,branch_id,warehouse_id,shift_id,local_invoice_no,currency_code,exchange_rate,note,allow_negative,payload_json,pricing_snapshot_json,status,created_at)
    values(?,?,?,?,?,?,?,?,?,?,?,?,'pending',?)`)
    .run(id, tenantId, payload.branch_id ?? null, payload.warehouse_id ?? null, payload.shift_id ?? null,
      payload.local_invoice_no ?? null, targetCurrency, payload.exchange_rate ?? 1, payload.note ?? null,
      payload.allow_negative ? 1 : 0, JSON.stringify(enriched), JSON.stringify({ currency_code: targetCurrency, line_count: pricedLines.length }), nowIso());
  enqueueOutboxEvent(db, { id, eventType: "pos.invoice.created", entityId: id, payload: { ...enriched, tenant_id: tenantId } });
  // skip_stock_delta: used when cloud/store reservation already decremented published availability.
  if (payload.warehouse_id && !payload.skip_stock_delta) applyStockDelta(db, tenantId, payload.warehouse_id, pricedLines, -1);
  const journalEntries = postAccountingForEvent(db, actor, tenantId, {
    triggerType: "pos.sale", sourceType: "local_sales", sourceId: id, amount: total,
    currencyCode: targetCurrency,
    description: `بيع فاتورة ${payload.local_invoice_no || id.slice(0, 8)}`, entryDate: nowIso().slice(0, 10),
  });
  const notifications = enqueueNotificationForEvent(db, {
    eventType: "pos.sale", sourceType: "local_sales", sourceId: id,
    note: { total, invoice_no: payload.local_invoice_no || id.slice(0, 8), amount: total, currency_code: targetCurrency },
  });
  logActivity(db, actor, "pos.sale.created", "local_sales", id, {
    total, currency_code: targetCurrency, local_invoice_no: payload.local_invoice_no || null,
    lines: pricedLines.length, auto_posted: journalEntries.length, notifications: notifications.length,
    pricing: "snapshot_at_sale",
    after: { local_total: total, status: "pending_local" },
  });
  return { id, status: "pending_local", total, currency_code: targetCurrency, lines: pricedLines, links: { journalEntries, notifications } };
}

/** Enqueues existing local rows once when cloud sync is enabled. */
export function enqueueLocalSnapshot(db, tables, tenantId = null) {
  const cfg = getConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return 0;
  let count = 0;
  for (const { moduleId, table } of tables) {
    let rows = [];
    try { rows = db.prepare(`select * from ${table} where local_dirty=1 limit 500`).all(); } catch { continue; }
    for (const row of rows) {
      if (enqueueModuleSyncEvent(db, { moduleId, op: "upsert", row, tenantId })) count++;
    }
  }
  return count;
}
