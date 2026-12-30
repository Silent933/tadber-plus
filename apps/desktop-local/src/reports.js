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
  const paid = Array.isArray(payload.payments) ? payload.payments.reduce((s, p) => s + num(p.amount), 0) : Math.max(0, num(payload.paid_amount || payload.amount_paid || 0));
  const cost = lines.reduce((s, l) => s + (num(l.qty) * num(l.unit_cost || l.cost || 0)), 0);
  const customer = String(payload.customer_name || payload.customer?.name || payload.contact_name || payload.contact?.name || "").trim() || "عميل نقدي/غير محدد";
  const due = Math.max(0, +(total - paid).toFixed(2));
  return { ...row, payload, lines, total, paid, cost, due, customer_name: customer, day: isoDay(row.created_at), currency_code: row.currency_code || payload.currency_code || "SYP" };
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

// Journal rows are balanced double-entry pairs (one row per debit/credit pair).
// aggregateJournals is shared by trial balance and per-account ledger so both use one source of truth.
function aggregateJournals(journals) {
  const byAccount = new Map();
  const byNo = new Map();
  let unattributed = 0;
  for (const j of journals) {
    const d = num(j.debit), c = num(j.credit);
    const g = byNo.get(j.no) || { no: j.no, debit: 0, credit: 0, rows: 0 };
    g.debit += d; g.credit += c; g.rows += 1;
    byNo.set(j.no, g);
    if (j.debit_account_id && d > 0) {
      const a = byAccount.get(j.debit_account_id) || { debit: 0, credit: 0, delta: 0 };
      a.debit += d; a.delta += d;
      byAccount.set(j.debit_account_id, a);
    } else if (d > 0) unattributed += d;
    if (j.credit_account_id && c > 0) {
      const a = byAccount.get(j.credit_account_id) || { debit: 0, credit: 0, delta: 0 };
      a.credit += c; a.delta -= c;
      byAccount.set(j.credit_account_id, a);
    } else if (c > 0) unattributed += c;
  }
  return { byAccount, byNo, unattributed };
}

function getAccountingRows(db, from, to, limit = 5000) {
  let accounts = [], vouchers = [], journals = [];
  try { accounts = db.prepare("select * from local_accounts order by code").all(); } catch {}
  try { vouchers = db.prepare("select * from local_vouchers order by created_at desc limit ?").all(limit).filter((r)=>inRange(r.voucher_date || r.created_at, from, to)); } catch {}
  try { journals = db.prepare("select * from local_journal_entries order by created_at desc limit ?").all(limit).filter((r)=>inRange(r.entry_date || r.created_at, from, to)); } catch {}
  return { accounts, vouchers, journals };
}

function daysBetween(a, b) {
  const da = new Date(a + "T00:00:00Z").getTime();
  const dbt = new Date(b + "T00:00:00Z").getTime();
  if (!Number.isFinite(da) || !Number.isFinite(dbt)) return 0;
  return Math.max(0, Math.floor((dbt - da) / 86400000));
}

function buildAging(sales, asOf) {
  const buckets = [
    { key: "current", label: "0-30 يوم", min: 0, max: 30, amount: 0, count: 0 },
    { key: "d31_60", label: "31-60 يوم", min: 31, max: 60, amount: 0, count: 0 },
    { key: "d61_90", label: "61-90 يوم", min: 61, max: 90, amount: 0, count: 0 },
    { key: "d90p", label: "أكثر من 90 يوم", min: 91, max: 99999, amount: 0, count: 0 },
  ];
  const rows = [];
  for (const s of sales) {
    if (s.due <= 0.0001) continue;
    const age = daysBetween(s.day, asOf);
    const bucket = buckets.find((b) => age >= b.min && age <= b.max) || buckets[buckets.length - 1];
    bucket.amount += s.due;
    bucket.count += 1;
    rows.push({
      id: s.id, day: s.day, customer_name: s.customer_name, invoice: s.local_invoice_no || s.payload?.local_invoice_no || s.id.slice(0, 8),
      total: s.total, paid: s.paid, due: s.due, age_days: age, bucket: bucket.label, currency_code: s.currency_code,
    });
  }
  rows.sort((a, b) => b.age_days - a.age_days || b.due - a.due);
  return { as_of: asOf, total_due: sum(rows, (r) => r.due), buckets, rows: rows.slice(0, 200) };
}

function buildCustomerStatements(sales) {
  const m = new Map();
  for (const s of sales) {
    const key = s.customer_name || "عميل نقدي/غير محدد";
    const prev = m.get(key) || { customer_name: key, invoices: 0, gross: 0, paid: 0, due: 0, last_day: s.day || "" };
    prev.invoices += 1;
    prev.gross += s.total;
    prev.paid += s.paid;
    prev.due += s.due;
    if ((s.day || "") > prev.last_day) prev.last_day = s.day || prev.last_day;
    m.set(key, prev);
  }
  return [...m.values()].map((r) => ({ ...r, gross: +r.gross.toFixed(2), paid: +r.paid.toFixed(2), due: +r.due.toFixed(2) }))
    .sort((a, b) => b.due - a.due || b.gross - a.gross);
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
  const receivablesDue = sum(sales, (s) => s.due);
  const aging = buildAging(sales, to);
  const customerStatements = buildCustomerStatements(sales);

  // inventory
  const lowStock = stock.filter((r) => r.min_qty > 0 && r.on_hand_qty <= r.min_qty)
    .sort((a,b)=> (a.on_hand_qty-a.min_qty) - (b.on_hand_qty-b.min_qty));
  const stockValueCost = sum(stock, (r) => r.stock_value_cost);
  const stockValueSell = sum(stock, (r) => r.stock_value_sell);

  // accounting
  const { accounts, vouchers, journals } = getAccountingRows(db, from, to);
  const receipts = sum(vouchers.filter((v)=>v.type==="receipt"), (v)=>v.amount);
  const payments = sum(vouchers.filter((v)=>v.type==="payment"), (v)=>v.amount);
  const journalDebit = sum(journals, (j)=>j.debit);
  const journalCredit = sum(journals, (j)=>j.credit);
  const agg = aggregateJournals(journals);
  const voucherByAccount = new Map();
  for (const v of vouchers) {
    if (!v.account_id) continue;
    const delta = v.type === "receipt" ? num(v.amount) : -num(v.amount);
    voucherByAccount.set(v.account_id, (voucherByAccount.get(v.account_id) || 0) + delta);
  }
  const trialBalance = accounts.map((a) => {
    const j = agg.byAccount.get(a.id) || { debit: 0, credit: 0, delta: 0 };
    const voucherDelta = voucherByAccount.get(a.id) || 0;
    const closing = num(a.balance);
    return {
      id: a.id, code: a.code, name: a.name, type: a.type,
      opening_balance: closing - j.delta - voucherDelta,
      period_debit: j.debit, period_credit: j.credit,
      voucher_delta: voucherDelta, closing_balance: closing,
    };
  });
  const trialDebit = sum(trialBalance, (r)=>r.period_debit);
  const trialCredit = sum(trialBalance, (r)=>r.period_credit);
  const compoundGroups = [...agg.byNo.values()].filter((g)=>g.rows > 1);
  const compoundBalanced = compoundGroups.every((g)=>Math.abs(g.debit - g.credit) < 0.01);
  const incomeRows = trialBalance.filter((r)=>r.type === "revenue" || r.type === "expense").map((r)=>({
    id: r.id, code: r.code, name: r.name, type: r.type,
    amount: r.type === "revenue" ? r.period_credit - r.period_debit : r.period_debit - r.period_credit,
  }));
  const totalRevenue = sum(incomeRows.filter((r)=>r.type === "revenue"), (r)=>r.amount);
  const totalExpenses = sum(incomeRows.filter((r)=>r.type === "expense"), (r)=>r.amount);
  const netIncome = totalRevenue - totalExpenses;
  const sumType = (type, negate=false) => {
    const v = sum(trialBalance.filter((r)=>r.type === type), (r)=>r.closing_balance);
    return negate ? -v : v;
  };
  const balanceSheet = {
    assets: sumType("asset"),
    liabilities: sumType("liability", true),
    equity: sumType("equity", true),
    net_income_from_accounts: - (sum(trialBalance.filter((r)=>r.type === "revenue"), (r)=>r.closing_balance) + sum(trialBalance.filter((r)=>r.type === "expense"), (r)=>r.closing_balance)),
  };
  balanceSheet.liabilities_and_equity = balanceSheet.liabilities + balanceSheet.equity + balanceSheet.net_income_from_accounts;
  balanceSheet.balanced = Math.abs(balanceSheet.assets - balanceSheet.liabilities_and_equity) < 0.01;
  let closedPeriod = null;
  try { closedPeriod = db.prepare("select * from local_accounting_periods where status='closed' and start_date<=? and end_date>=? order by start_date desc limit 1").get(to, from) || null; } catch {}
  const accountNames = new Map(accounts.map((a)=>[a.id, a.name]));
  const journalLines = journals.slice(0, 30).map((j)=>({
    id: j.id, no: j.no, entry_date: j.entry_date, description: j.description,
    debit: num(j.debit), credit: num(j.credit),
    debit_account: accountNames.get(j.debit_account_id) || j.debit_account_id || "غير محدد",
    credit_account: accountNames.get(j.credit_account_id) || j.credit_account_id || "غير محدد",
    status: j.status,
  }));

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
  checks.push({ id: "journal.compound_balanced", ok: compoundBalanced, detail: `compound_groups=${compoundGroups.length}` });
  checks.push({ id: "journal.accounts_attributed", ok: Math.abs(agg.unattributed) < 0.01, detail: `unattributed=${agg.unattributed.toFixed(2)}` });
  checks.push({ id: "accounting.trial_balance", ok: Math.abs(trialDebit - trialCredit) < 0.01 && Math.abs(agg.unattributed) < 0.01, detail: `debit=${trialDebit.toFixed(2)} credit=${trialCredit.toFixed(2)}` });
  const incomePeriodDelta = sum(trialBalance.filter((r)=>r.type === "revenue" || r.type === "expense"), (r)=>r.period_debit - r.period_credit);
  checks.push({ id: "accounting.income_statement", ok: Math.abs(netIncome + incomePeriodDelta) < 0.01, detail: `revenue=${totalRevenue.toFixed(2)} expenses=${totalExpenses.toFixed(2)} net=${netIncome.toFixed(2)}` });
  checks.push({ id: "accounting.balance_sheet", ok: balanceSheet.balanced, detail: `assets=${balanceSheet.assets.toFixed(2)} liabilities+equity=${balanceSheet.liabilities_and_equity.toFixed(2)}` });
  checks.push({ id: "receivables.consistent", ok: Math.abs(sum(customerStatements, (r)=>r.due) - receivablesDue) < 0.01, detail: `due=${receivablesDue.toFixed(2)}` });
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
      receivables_due: receivablesDue,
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
      trial_balance_balanced: Math.abs(trialDebit - trialCredit) < 0.01 && Math.abs(agg.unattributed) < 0.01,
      total_revenue: totalRevenue,
      total_expenses: totalExpenses,
      net_income: netIncome,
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
    charts: { sales_by_day: salesByDay, top_products: topProducts, payment_mix: paymentMix, ar_aging: aging.buckets.map((b)=>({ key: b.label, value: b.amount, count: b.count })) },
    tables: {
      low_stock: lowStock.slice(0, 20).map((r) => ({ name: r.variant_name || r.variant_id, sku: r.sku, warehouse: r.warehouse_name || r.warehouse_id, on_hand_qty: r.on_hand_qty, min_qty: r.min_qty, value_cost: r.stock_value_cost })),
      recent_sales: sales.slice(0, 20).map((s) => ({ id: s.id, day: s.day, total: s.total, paid: s.paid, due: s.due, customer_name: s.customer_name, currency_code: s.currency_code, local_invoice_no: s.local_invoice_no || s.payload?.local_invoice_no || s.id.slice(0,8), lines: s.lines.length })),
      customer_statements: customerStatements.slice(0, 100),
      aging: aging.rows,
      accounts: accounts.slice(0, 30).map((a)=>({ code:a.code, name:a.name, type:a.type, balance:num(a.balance) })),
      vouchers: vouchers.slice(0, 20).map((v)=>({ id:v.id, no:v.no, type:v.type, amount:num(v.amount), voucher_date:v.voucher_date, description:v.description })),
      trial_balance: trialBalance.slice(0, 100),
      journal_lines: journalLines,
      income_statement: incomeRows.slice(0, 100),
    },
    receivables: { ...aging, statements: customerStatements.slice(0, 100) },
    accounting: {
      trial_balance: { rows: trialBalance.slice(0, 100), total_debit: trialDebit, total_credit: trialCredit, balanced: Math.abs(trialDebit - trialCredit) < 0.01 && Math.abs(agg.unattributed) < 0.01 },
      income_statement: { rows: incomeRows.slice(0, 100), total_revenue: totalRevenue, total_expenses: totalExpenses, net_income: netIncome },
      balance_sheet: balanceSheet,
      closed_period: closedPeriod ? { id: closedPeriod.id, name: closedPeriod.name, start_date: closedPeriod.start_date, end_date: closedPeriod.end_date } : null,
      journal_lines: journalLines,
    },
    consistency: { ok: checks.every((c)=>c.ok), checks },
  };
}

// Per-account detailed ledger (manager only; driven from the same journal/voucher sources).
export function buildAccountLedger(db, accountId, opts = {}) {
  const id = String(accountId || "").trim();
  if (!id) return { ok: false, error: "account_required" };
  const account = db.prepare("select * from local_accounts where id=?").get(id);
  if (!account) return { ok: false, error: "account_not_found" };
  const today = new Date().toISOString().slice(0, 10);
  const from = opts.from || today.slice(0, 8) + "01";
  const to = opts.to || today;
  const { vouchers, journals } = getAccountingRows(db, from, to, 10000);
  const agg = aggregateJournals(journals);
  const j = agg.byAccount.get(id) || { debit: 0, credit: 0, delta: 0 };
  const accountVouchers = vouchers.filter((v)=>v.account_id === id);
  const voucherDelta = sum(accountVouchers, (v)=>v.type === "receipt" ? num(v.amount) : -num(v.amount));
  const entries = [];
  for (const row of journals) {
    const d = row.debit_account_id === id ? num(row.debit) : 0;
    const c = row.credit_account_id === id ? num(row.credit) : 0;
    if (!d && !c) continue;
    entries.push({ day: isoDay(row.entry_date || row.created_at), kind: "journal", no: row.no, description: row.description || "", debit: d, credit: c, delta: d - c, source_type: row.source_type || null, source_id: row.source_id || null });
  }
  for (const v of accountVouchers) {
    const delta = v.type === "receipt" ? num(v.amount) : -num(v.amount);
    entries.push({ day: isoDay(v.voucher_date || v.created_at), kind: "voucher", no: v.no, description: v.description || v.type, debit: delta > 0 ? delta : 0, credit: delta < 0 ? -delta : 0, delta });
  }
  entries.sort((a,b)=> String(a.day).localeCompare(String(b.day)) || String(a.no||"").localeCompare(String(b.no||"")));
  const closing = num(account.balance);
  const opening = closing - j.delta - voucherDelta;
  let running = opening;
  for (const e of entries) { running += e.delta; e.balance = running; }
  return {
    ok: true, account: { id: account.id, code: account.code, name: account.name, type: account.type },
    range: { from, to }, currency_code: (opts.currency_code || q.getMeta(db, "currency_code") || "SYP").toUpperCase(),
    opening_balance: opening, closing_balance: closing,
    total_debit: j.debit, total_credit: j.credit, voucher_delta: voucherDelta,
    entries: entries.slice(-200),
  };
}
