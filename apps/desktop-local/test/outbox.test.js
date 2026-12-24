import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "../src/db.js";
import { createLocalSale, listOutbox, markEvents, syncStatus, setStock } from "../src/sync.js";

function tmpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-pos-"));
  return { dir, db: openDb(path.join(dir, "pos.sqlite")) };
}

test("sale saves locally to outbox (offline)", () => {
  const { db } = tmpDb();
  const res = createLocalSale(db, {
    tenant_id: "t1", branch_id: "b1", warehouse_id: "w1", currency_code: "USD",
    lines: [{ variant_id: "v1", qty: 2, unit_price: 3 }], payments: [{ method_name: "cash", amount: 6 }]
  });
  assert.equal(res.status, "pending_local");
  const outbox = listOutbox(db);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].event_type, "pos.invoice.created");
  assert.equal(outbox[0].status, "pending");
  const st = syncStatus(db);
  assert.equal(st.pending, 1);
});

test("markEvents synced is idempotent-friendly (no pending)", () => {
  const { db } = tmpDb();
  const res = createLocalSale(db, { tenant_id:"t1", branch_id:"b1", warehouse_id:"w1", currency_code:"USD", lines:[{variant_id:"v1",qty:1,unit_price:1}], payments:[] });
  markEvents(db, [res.id], "synced");
  markEvents(db, [res.id], "synced");
  const st = syncStatus(db);
  assert.equal(st.pending, 0);
  assert.equal(listOutbox(db)[0].status, "synced");
});

test("local stock decrements and records negative conflict", () => {
  const { db } = tmpDb();
  setStock(db, "t1", "w1", "v1", 1);
  createLocalSale(db, { tenant_id:"t1", branch_id:"b1", warehouse_id:"w1", currency_code:"USD", lines:[{variant_id:"v1",qty:2,unit_price:1}], payments:[] });
  const row = db.prepare("select on_hand_qty from local_stock where tenant_id='t1' and warehouse_id='w1' and variant_id='v1'").get();
  assert.equal(Number(row.on_hand_qty), -1);
  const conflicts = db.prepare("select * from conflicts").all();
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].kind, "negative_stock");
});
