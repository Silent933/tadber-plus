const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const ROUNDING_RULES = [
  { id: "nearest_1", label: "أقرب 1" },
  { id: "nearest_5", label: "أقرب 5" },
  { id: "nearest_10", label: "أقرب 10" },
  { id: "nearest_50", label: "أقرب 50" },
  { id: "nearest_100", label: "أقرب 100" },
  { id: "ceil_1", label: "تقريب للأعلى (1)" },
  { id: "floor_1", label: "تقريب للأسفل (1)" },
  { id: "none", label: "بدون تقريب" },
];

function roundByRule(value, rule) {
  const v = num(value);
  switch (rule) {
    case "nearest_5": return Math.round(v / 5) * 5;
    case "nearest_10": return Math.round(v / 10) * 10;
    case "nearest_50": return Math.round(v / 50) * 50;
    case "nearest_100": return Math.round(v / 100) * 100;
    case "ceil_1": return Math.ceil(v);
    case "floor_1": return Math.floor(v);
    case "none": return Math.round(v * 100) / 100;
    case "nearest_1":
    default:
      return Math.round(v);
  }
}

export function normalizeRoundingRule(rule, currencyCode) {
  if (rule && ROUNDING_RULES.some((r) => r.id === rule)) return rule;
  const c = String(currencyCode || "").toUpperCase();
  if (["SYP", "YER", "IQD", "LBP"].includes(c)) return "nearest_1";
  return "none";
}

export function getExchangeRate(db, fromCurrency, toCurrency) {
  const from = String(fromCurrency || "").trim().toUpperCase();
  const to = String(toCurrency || "").trim().toUpperCase();
  if (!from || !to) return null;
  if (from === to) return { rate: 1, from_currency: from, to_currency: to, source: "identity" };
  try {
    const row = db.prepare(
      `select * from local_exchange_rates where is_active=1 and upper(from_currency)=? and upper(to_currency)=? limit 1`
    ).get(from, to);
    if (row && num(row.rate) > 0) return { ...row, rate: num(row.rate), source: "table" };
  } catch {}
  try {
    const sale = String(db.prepare("select value from meta where key='currency_code'").get()?.value || "").trim().toUpperCase();
    const legacy = num(db.prepare("select value from meta where key='exchange_rate'").get()?.value || 0);
    const base = String(db.prepare("select value from meta where key='base_currency_code'").get()?.value || "").trim().toUpperCase();
    if (legacy > 0 && from === base && to === sale) return { rate: legacy, from_currency: from, to_currency: to, source: "legacy" };
  } catch {}
  return null;
}

export function listExchangeRates(db) {
  try {
    return db.prepare(`select * from local_exchange_rates order by is_active desc, from_currency asc, to_currency asc, updated_at desc`).all();
  } catch { return []; }
}

export function upsertExchangeRate(db, { from_currency, to_currency, rate, is_active = true }, actor = null) {
  const from = String(from_currency || "").trim().toUpperCase();
  const to = String(to_currency || "").trim().toUpperCase();
  const r = num(rate);
  if (!from || !to) throw new Error("عملة المصدر والهدف مطلوبة");
  if (from === to) throw new Error("عملة المصدر والهدف يجب أن تكونا مختلفتين");
  if (!(r > 0)) throw new Error("سعر الصرف يجب أن يكون أكبر من صفر");
  const now = new Date().toISOString();
  const existing = db.prepare(`select id from local_exchange_rates where upper(from_currency)=? and upper(to_currency)=?`).get(from, to);
  const id = existing?.id || `fx_${from}_${to}`;
  db.prepare(`insert into local_exchange_rates(id,from_currency,to_currency,rate,is_active,updated_by,created_at,updated_at)
    values(?,?,?,?,?,?,?,?)
    on conflict(id) do update set rate=excluded.rate, is_active=excluded.is_active, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(id, from, to, r, is_active ? 1 : 0, actor?.name || actor?.id || null, now, now);
  try {
    const sale = String(db.prepare("select value from meta where key='currency_code'").get()?.value || "").trim().toUpperCase();
    const base = String(db.prepare("select value from meta where key='base_currency_code'").get()?.value || "").trim().toUpperCase();
    if (from === base && to === sale) {
      db.prepare("insert into meta(key,value) values('exchange_rate',?) on conflict(key) do update set value=excluded.value").run(String(r));
    }
  } catch {}
  return db.prepare(`select * from local_exchange_rates where id=?`).get(id);
}

/**
 * Resolve a variant's sell price in the target (sale/receipt/store) currency.
 * Returns raw converted value and the final rounded unit price. Never mutates DB.
 */
export function resolveVariantPrice(db, variant, { targetCurrency, quantity = 1 } = {}) {
  const target = String(targetCurrency || db.prepare("select value from meta where key='currency_code'").get()?.value || "SYP").trim().toUpperCase() || "SYP";
  const mode = String(variant?.pricing_mode || "fixed").toLowerCase() === "fx" ? "fx" : "fixed";
  const roundingRule = normalizeRoundingRule(variant?.rounding_rule, target);
  const qty = num(quantity) || 1;

  if (mode === "fx") {
    const baseAmount = num(variant?.fx_price ?? variant?.price);
    const baseCurrency = String(variant?.fx_currency || variant?.currency_code || "").trim().toUpperCase();
    if (!baseCurrency) {
      return { ok: false, error: "لم يتم تحديد عملة الأساس للصنف المرتبط بسعر الصرف", pricing_mode: "fx", target_currency: target };
    }
    const fx = getExchangeRate(db, baseCurrency, target);
    if (!fx || !(num(fx.rate) > 0)) {
      return { ok: false, error: `سعر الصرف غير متوفر (${baseCurrency} → ${target})`, pricing_mode: "fx", base_amount: baseAmount, base_currency: baseCurrency, target_currency: target };
    }
    const raw = baseAmount * num(fx.rate);
    const unit = roundByRule(raw, roundingRule);
    return {
      ok: true,
      pricing_mode: "fx",
      unit_price: unit,
      raw_unit_price: raw,
      base_amount: baseAmount,
      base_currency: baseCurrency,
      target_currency: target,
      rate_used: num(fx.rate),
      rate_source: fx.source || "table",
      rounding_rule: roundingRule,
      quantity: qty,
      line_total: Math.round(unit * qty * 100) / 100,
    };
  }

  const fixedPrice = num(variant?.price);
  const fixedCurrency = String(variant?.currency_code || target).trim().toUpperCase() || target;
  if (fixedCurrency === target) {
    const finalUnit = variant?.rounding_rule ? roundByRule(fixedPrice, roundingRule) : fixedPrice;
    return {
      ok: true,
      pricing_mode: "fixed",
      unit_price: finalUnit,
      raw_unit_price: fixedPrice,
      base_amount: fixedPrice,
      base_currency: fixedCurrency,
      target_currency: target,
      rate_used: 1,
      rate_source: "identity",
      rounding_rule: variant?.rounding_rule ? roundingRule : null,
      quantity: qty,
      line_total: Math.round(finalUnit * qty * 100) / 100,
    };
  }
  const fx = getExchangeRate(db, fixedCurrency, target);
  if (!fx || !(num(fx.rate) > 0)) {
    return { ok: false, error: `سعر الصرف غير متوفر (${fixedCurrency} → ${target})`, pricing_mode: "fixed", base_amount: fixedPrice, base_currency: fixedCurrency, target_currency: target };
  }
  const raw = fixedPrice * num(fx.rate);
  const unit = roundByRule(raw, roundingRule);
  return {
    ok: true,
    pricing_mode: "fixed_fx",
    unit_price: unit,
    raw_unit_price: raw,
    base_amount: fixedPrice,
    base_currency: fixedCurrency,
    target_currency: target,
    rate_used: num(fx.rate),
    rate_source: fx.source || "table",
    rounding_rule: roundingRule,
    quantity: qty,
    line_total: Math.round(unit * qty * 100) / 100,
  };
}

export function resolveCartPricing(db, lines, { targetCurrency } = {}) {
  const out = [];
  for (const line of lines || []) {
    const variant = line.__variant || line.variant || line;
    const qty = Math.max(0, num(line.qty));
    const r = resolveVariantPrice(db, variant, { targetCurrency, quantity: qty });
    out.push({
      ...r,
      variant_id: line.variant_id || variant?.id || null,
      quantity: qty,
      discount_amount: num(line.discount_amount),
      tax_amount: num(line.tax_amount),
    });
  }
  const errors = out.filter((x) => !x.ok);
  const total = out.reduce((s, l) => s + (num(l.line_total) - num(l.discount_amount) + num(l.tax_amount)), 0);
  return { ok: errors.length === 0, lines: out, errors, total: Math.round(total * 100) / 100, target_currency: String(targetCurrency || "").toUpperCase() };
}

export function pricingSnapshotForLine(variant, resolved) {
  if (!resolved || !resolved.ok) return null;
  return {
    pricing_mode: resolved.pricing_mode,
    base_amount: resolved.base_amount,
    base_currency: resolved.base_currency,
    target_currency: resolved.target_currency,
    rate_used: resolved.rate_used,
    rate_source: resolved.rate_source,
    rounding_rule: resolved.rounding_rule || null,
    raw_unit_price: resolved.raw_unit_price,
    unit_price_final: resolved.unit_price,
  };
}
