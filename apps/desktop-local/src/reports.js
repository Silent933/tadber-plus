import { q } from "./db.js";

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const isoDay = (d) => String(d || "").slice(0, 10);
const inRange = (day, from, to) => {
  const x = isoDay(day);
  if (!x) return false;
  if (from && x < from) return false;
  if (to && x > to) return false;
  return true;
};

function parseSale(row) {
  let payload = {};
  try { payload = JSON.parse(row.payload_json || "{}"); } catch {}
  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  const total = num(payload.local_total ?? row.total ?? lines.reduce((s, l) => s + num(l.qty) * num(l.unit_price) - num(l.discount_amount) + num(l.tax_amount), 0));
  const paid = Array.isArray(payload.payments) ? payload.payments.reduce((s, p) => s + num(p.amount), 0) : 0;
  const cost = lines.reduce((s, l) => s + (num(l.qty) * num(l.unit_cost || l.cost || 0)), 0);
  return { ...row, payload, lines, total, paid, cost, day: isoDay(row.created_at), currency_code: row.currency_code || payload.currency_code || "SYP" };
}

function getSales(db, { from, to } = {}) {
  let rows = [];
  try { rows = db.prepare("select * from local_sales order by created_at desc limit 5000").all(); } catch { return []; }
  return rows.map(parseSale).filter((r) => inRange(r.day, from, to));
}

function getReturns(db, { from, to } = {}) {
  try {
    return db.prepare("select * from local_returns order by created_at desc limit 2000").all()
      .filter((r) => inRange(r.created_at, from, to))
      .map((r) => { let p={}; try{p=JSON.parse(r.payload_json||"{}");}catch{} return { ...r, payload:p, day: isoDay(r.created_at) }; });
  } catch { return []; }
}

function getStockRows(db) {
  try {
    const rows = db.prepare(`
      select s.*, v.name as variant_name, v.sku, v.min_qty, v.cost, v.price, v.currency_code, v.pricing_mode, v.fx_price, v.fx_currency,
             w.name as warehouse_name
      from local_stock s
      left join local_variants v on v.id=s.variant_id
      left join local_warehouses w on w.id=s.warehouse_id
    `).all();
    return rows.map((r) => ({
      ...r,
      on_hand_qty: num(r.on_hand_qty),
      min_qty: num(r.min_qty),
      cost: num(r.cost),
      price: num(r.price),
      stock_value_cost: num(r.on_hand_qty) * num(r.cost),
      stock_value_sell: num(r.on_hand_qty) * num(r.price),
    }));
  } catch { return []; }
}

function sum(arr, pick) { return arr.reduce((s, x) => s + num(pick(x)), 0); }
function groupSum(rows, keyFn, valFn) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r) || "غير محدد";
    m.set(k, (m.get(k) || 0) + num(valFn(r)));
  }
  return [...m.entries()].map(([key, value]) => ({ key, value })).sort((a,b)=>b.value-a.value);
}

export function buildReports(db, opts = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const from = opts.from || today.slice(0, 8) + "01";
  const to = opts.to || today;
  const currency = (opts.currency_code || q.getMeta(db, "currency_code") || "SYP").toUpperCase();

  const sales = getSales(db, { from, to });
  const allSales = getSales(db, { from: "0000-01-01", to: "9999-12-31" });
  const returns = getReturns(db, { from, to });
  const stock = getStockRows(db);

  const saleLines = sales.flatMap((s) => s.lines.map((l) => ({ ...l, sale_id: s.id, day: s.day, currency_code: s.currency_code })));
  const grossSales = sum(sales, (s) => s.total);
  const paidSales = sum(sales, (s) => s.paid);
  const discounts = sum(saleLines, (l) => l.discount_amount);
  const tax = sum(saleLines, (l) => l.tax_amount);
  const cogs = sum(sales, (s) => s.cost); // 0 when cost snapshots unavailable; still reported honestly
  const grossProfit = grossSales - cogs;
  const returnCount = returns.length;

  // inventory
  const lowStock = stock.filter((r) => r.min_qty > 0 && r.on_hand_qty <= r.min_qty)
    .sort((a,b)=> (a.on_hand_qty-a.min_qty) - (b.on_hand_qty-b.min_qty));
  const stockValueCost = sum(stock, (r) => r.stock_value_cost);
  const stockValueSell = sum(stock, (r) => r.stock_value_sell);

  // accounting
  let accounts = []; let vouchers = []; let journals = [];
  try { accounts = db.prepare("select * from local_accounts order by code").all(); } catch {}
  try { vouchers = db.prepare("select * from local_vouchers order by created_at desc limit 2000").all().filter((r)=>inRange(r.voucher_date || r.created_at, from, to)); } catch {}
  try { journals = db.prepare("select * from local_journal_entries order by created_at desc limit 2000").all().filter((r)=>inRange(r.entry_date || r.created_at, from, to)); } catch {}
  const receipts = sum(vouchers.filter((v)=>v.type==="receipt"), (v)=>v.amount);
  const payments = sum(vouchers.filter((v)=>v.type==="payment"), (v)=>v.amount);
  const journalDebit = sum(journals, (j)=>j.debit);
  const journalCredit = sum(journals, (j)=>j.credit);

  // CRM / HR / ops
  let contacts=0, quotes=0, quotesAccepted=0, employees=0, payroll=0, notif=0, outboxPending=0, outboxError=0;
  try { contacts = db.prepare("select count(*) c from local_crm_contacts").get().c; } catch {}
  try { quotes = db.prepare("select count(*) c from local_crm_quotes").get().c; } catch {}
  try { quotesAccepted = db.prepare("select count(*) c from local_crm_quotes where status='accepted'").get().c; } catch {}
  try { employees = db.prepare("select count(*) c from local_hr_employees where is_active=1").get().c; } catch {}
  try { payroll = db.prepare("select coalesce(sum(net),0) s from local_hr_payroll_runs").get().s; } catch {}
  try { notif = db.prepare("select count(*) c from local_notification_jobs").get().c; } catch {}
  try { outboxPending = db.prepare("select count(*) c from sync_outbox where status in ('pending','error')").get().c; } catch {}
  try { outboxError = db.prepare("select count(*) c from sync_outbox where status='error'").get().c; } catch {}

  const salesByDay = groupSum(sales, (s)=>s.day, (s)=>s.total).sort((a,b)=>a.key.localeCompare(b.key));
  const topProducts = (() => {
    const m = new Map();
    for (const s of sales) for (const l of s.lines) {
      const k = l.variant_id || l.name || "unknown";
      const prev = m.get(k) || { key: k, name: l.name || l.variant_id || k, qty: 0, total: 0 };
      prev.qty += num(l.qty);
      prev.total += num(l.qty) * num(l.unit_price) - num(l.discount_amount) + num(l.tax_amount);
      if (l.name) prev.name = l.name;
      m.set(k, prev);
    }
    return [...m.values()].sort((a,b)=>b.total-a.total).slice(0, 10);
  })();

  const paymentMix = (() => {
    const m = new Map();
    for (const s of sales) for (const p of (s.payload.payments || [])) {
      const k = p.method_name || p.method || "cash";
      m.set(k, (m.get(k) || 0) + num(p.amount));
    }
    return [...m.entries()].map(([key,value])=>({key,value})).sort((a,b)=>b.value-a.value);
  })();

  // Consistency checks (same source of truth)
  const checks = [];
  const lineTotal = sum(saleLines, (l)=> num(l.qty)*num(l.unit_price) - num(l.discount_amount) + num(l.tax_amount));
  checks.push({ id: "sales.lines_vs_header", ok: Math.abs(lineTotal - grossSales) < 0.01, detail: `lines=${lineTotal.toFixed(2)} header=${grossSales.toFixed(2)}` });
  checks.push({ id: "journal.balanced", ok: Math.abs(journalDebit - journalCredit) < 0.01, detail: `debit=${journalDebit.toFixed(2)} credit=${journalCredit.toFixed(2)}` });
  checks.push({ id: "stock.no_negative", ok: stock.every((r)=>r.on_hand_qty >= -0.0001), detail: `negative=${stock.filter((r)=>r.on_hand_qty < -0.0001).length}` });
  checks.push({ id: "pricing.snapshot_present", ok: sales.every((s)=> s.lines.every((l)=> !l.variant_id || l.price_snapshot || l.unit_price != null)), detail: `sales=${sales.length}` });

  return {
    ok: true,
    range: { from, to },
    currency_code: currency,
    generated_at: new Date().toISOString(),
    kpis: {
      gross_sales: grossSales,
      paid_sales: paidSales,
      sales_count: sales.length,
      avg_ticket: sales.length ? grossSales / sales.length : 0,
      discounts,
      tax,
      cogs,
      gross_profit: grossProfit,
      returns_count: returnCount,
      stock_value_cost: stockValueCost,
      stock_value_sell: stockValueSell,
      low_stock_count: lowStock.length,
      receipts,
      payments,
      net_cash_flow: receipts - payments,
      journal_debit: journalDebit,
      journal_credit: journalCredit,
      contacts,
      quotes,
      quotes_accepted: quotesAccepted,
      employees_active: employees,
      payroll_total: num(payroll),
      notifications: notif,
      outbox_pending: outboxPending,
      outbox_error: outboxError,
      all_time_sales: sum(allSales, (s)=>s.total),
    },
    charts: { sales_by_day: salesByDay, top_products: topProducts, payment_mix: paymentMix },
    tables: {
      low_stock: lowStock.slice(0, 20).map((r) => ({ name: r.variant_name || r.variant_id, sku: r.sku, warehouse: r.warehouse_name || r.warehouse_id, on_hand_qty: r.on_hand_qty, min_qty: r.min_qty, value_cost: r.stock_value_cost })),
      recent_sales: sales.slice(0, 20).map((s) => ({ id: s.id, day: s.day, total: s.total, currency_code: s.currency_code, local_invoice_no: s.local_invoice_no || s.payload?.local_invoice_no || s.id.slice(0,8), lines: s.lines.length })),
      accounts: accounts.slice(0, 30).map((a)=>({ code:a.code, name:a.name, type:a.type, balance:num(a.balance) })),
      vouchers: vouchers.slice(0, 20).map((v)=>({ id:v.id, no:v.no, type:v.type, amount:num(v.amount), voucher_date:v.voucher_date, description:v.description })),
    },
    consistency: { ok: checks.every((c)=>c.ok), checks },
  };
}
