import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import test from "node:test";
import { openDb } from "../src/db.js";
import { createModuleRow } from "../src/local-modules.js";
import { resolveVariantPrice, upsertExchangeRate } from "../src/pricing.js";
import { createLocalSale } from "../src/sync.js";

const TENANT = "88888888-8888-4888-8888-888888888888";
const ACTOR = { id: "u1", name: "Mgr", role: "manager", tenant_id: TENANT };

function tmpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-price-"));
  const db = openDb(path.join(dir, "pos.sqlite"));
  db.prepare("insert into activation(id,tenant_id) values(1,?) on conflict(id) do update set tenant_id=excluded.tenant_id").run(TENANT);
  db.prepare("insert into meta(key,value) values('currency_code','SYP') on conflict(key) do update set value=excluded.value").run();
  db.prepare("insert into meta(key,value) values('base_currency_code','USD') on conflict(key) do update set value=excluded.value").run();
  return { dir, db };
}

test("FX-linked pricing resolves by exchange rate and snapshots at sale", () => {
  const { dir, db } = tmpDb();
  try {
    upsertExchangeRate(db, { from_currency: "USD", to_currency: "SYP", rate: 14000, is_active: true }, ACTOR);
    const v = createModuleRow(db, "catalog.products", {
      name: "Shampoo", sku: "SH1", pricing_mode: "fx", fx_price: 1, fx_currency: "USD", currency_code: "USD", price: 1, is_active: true,
    }, ACTOR, TENANT);
    const r = resolveVariantPrice(db, { ...v, pricing_mode: "fx", fx_price: 1, fx_currency: "USD" }, { targetCurrency: "SYP", quantity: 2 });
    assert.equal(r.ok, true);
    assert.equal(r.unit_price, 14000);
    assert.equal(r.line_total, 28000);
    assert.equal(r.rate_used, 14000);

    const sale = createLocalSale(db, {
      idempotency_key: "s1", warehouse_id: "w1", currency_code: "SYP",
      lines: [{ variant_id: v.id, qty: 2, discount_amount: 0, tax_amount: 0 }],
    }, ACTOR);
    assert.equal(sale.total, 28000);
    assert.equal(sale.lines[0].price_snapshot.rate_used, 14000);
    assert.equal(sale.lines[0].price_snapshot.pricing_mode, "fx");

    // Change rate; old sale remains unchanged, new resolution changes.
    upsertExchangeRate(db, { from_currency: "USD", to_currency: "SYP", rate: 15000, is_active: true }, ACTOR);
    const r2 = resolveVariantPrice(db, { ...v, pricing_mode: "fx", fx_price: 1, fx_currency: "USD" }, { targetCurrency: "SYP", quantity: 1 });
    assert.equal(r2.unit_price, 15000);
    const saved = db.prepare("select payload_json from local_sales where id='s1'").get();
    const payload = JSON.parse(saved.payload_json);
    assert.equal(payload.lines[0].unit_price, 14000); // historical snapshot preserved
    assert.equal(payload.lines[0].price_snapshot.rate_used, 14000);
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("fixed pricing and rounding rules work", () => {
  const { dir, db } = tmpDb();
  try {
    upsertExchangeRate(db, { from_currency: "USD", to_currency: "SYP", rate: 14960, is_active: true }, ACTOR);
    const fixed = createModuleRow(db, "catalog.products", {
      name: "Cream", sku: "C1", pricing_mode: "fixed", price: 2500, currency_code: "SYP", is_active: true,
    }, ACTOR, TENANT);
    const r = resolveVariantPrice(db, { ...fixed, pricing_mode: "fixed", price: 2500, currency_code: "SYP" }, { targetCurrency: "SYP", quantity: 1 });
    assert.equal(r.ok, true);
    assert.equal(r.unit_price, 2500);

    const fxRound = resolveVariantPrice(db, { pricing_mode: "fx", fx_price: 1, fx_currency: "USD", rounding_rule: "nearest_100" }, { targetCurrency: "SYP", quantity: 1 });
    assert.equal(fxRound.ok, true);
    assert.equal(fxRound.unit_price, 15000); // 14960 rounded to nearest 100
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
