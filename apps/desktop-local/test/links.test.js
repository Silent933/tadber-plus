import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { openDb } from "../src/db.js";
import {
  createLocalSale, setStock, pushOutbox, saveSession, syncStatus,
} from "../src/sync.js";
import { createModuleRow, applyModuleAction, updateModuleRow } from "../src/local-modules.js";
import { detectCapabilities, deterministicUuid } from "../src/cloud-sync.js";

const TENANT = "88888888-8888-4888-8888-888888888888";
const ACTOR = { id: "u1", name: "مدير المحل", role: "manager", tenant_id: TENANT };

function add(db, moduleId, body) {
  return createModuleRow(db, moduleId, body, ACTOR, TENANT);
}

function tmpDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-links-"));
  const db = openDb(path.join(dir, "pos.sqlite"));
  db.prepare("insert into activation(id,tenant_id) values(1,?) on conflict(id) do update set tenant_id=excluded.tenant_id").run(TENANT);
  db.prepare("update meta set value=? where key='currency_code'").run("SYP");
  return { dir, db };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

test("sale links: idempotency, auto journal, low-stock notification and FIFO batches", () => {
  const { dir, db } = tmpDb();
  try {
    const cash = add(db, "accounting.accounts", { code: "101", name: "الصندوق", type: "asset", normal_balance: "debit" }, ACTOR);
    const sales = add(db, "accounting.accounts", { code: "401", name: "المبيعات", type: "revenue", normal_balance: "credit" }, ACTOR);
    add(db, "accounting.auto-posting", {
      name: "بيع", trigger_type: "pos.sale", debit_account_id: cash.id, credit_account_id: sales.id, is_active: true,
    }, ACTOR);
    add(db, "notifications.templates", { code: "sale_receipt", channel: "whatsapp", body: " invoice {{invoice_no}} {{total}}", is_active: true }, ACTOR);
    add(db, "notifications.templates", { code: "low_stock", event_type: "inventory.low_stock", channel: "whatsapp", body: "تنبيه نقص", is_active: true }, ACTOR);
    add(db, "notifications.subscriptions", { event_type: "pos.sale", contact: "0911111111", channel: "whatsapp", is_active: true }, ACTOR);
    add(db, "inventory.batches", {
      warehouse_id: "w1", variant_id: "v1", batch_no: "B1", expiry_date: "2027-01-01", qty: 3,
    }, ACTOR);
    add(db, "inventory.batches", {
      warehouse_id: "w1", variant_id: "v1", batch_no: "B2", expiry_date: "2027-06-01", qty: 5,
    }, ACTOR);
    db.prepare("insert into local_variants(id,tenant_id,name,min_qty) values('v1',?,'شامبو',5)").run(TENANT);
    setStock(db, TENANT, "w1", "v1", 10);

    const payload = {
      idempotency_key: "sale_fixed_key", tenant_id: TENANT, warehouse_id: "w1",
      currency_code: "SYP", local_invoice_no: "INV-1",
      lines: [{ variant_id: "v1", qty: 6, unit_price: 100, discount_amount: 0, tax_amount: 0 }],
      payments: [{ method_name: "cash", amount: 600 }],
    };
    const first = createLocalSale(db, payload, ACTOR);
    assert.equal(first.status, "pending_local");
    assert.equal(first.total, 600);
    assert.equal(first.links.journalEntries.length, 1);
    assert.equal(first.links.notifications.length, 1);

    const second = createLocalSale(db, payload, ACTOR);
    assert.equal(second.duplicate, true);
    assert.equal(second.id, first.id);
    assert.equal(db.prepare("select count(*) c from local_sales").get().c, 1);
    assert.equal(db.prepare("select count(*) c from sync_outbox where event_type='pos.invoice.created'").get().c, 1);
    assert.equal(db.prepare("select on_hand_qty from local_stock where tenant_id=? and warehouse_id='w1' and variant_id='v1'").get(TENANT).on_hand_qty, 4);
    assert.equal(db.prepare("select count(*) c from local_journal_entries where source_id=?").get(first.id).c, 1);
    assert.equal(db.prepare("select count(*) c from local_notification_jobs where source_id=?").get(first.id).c, 1);
    assert.equal(db.prepare("select balance from local_accounts where id=?").get(cash.id).balance, 600);
    assert.equal(db.prepare("select balance from local_accounts where id=?").get(sales.id).balance, -600);

    // FEFO: earliest expiry consumed first (B1=3, B2=3 left -> 2).
    const batches = db.prepare("select batch_no, qty from local_stock_batches order by batch_no").all();
    assert.deepEqual(batches.map((b) => ({ batch_no: b.batch_no, qty: Number(b.qty) })),
      [{ batch_no: "B1", qty: 0 }, { batch_no: "B2", qty: 2 }]);
    // Low-stock crossing alert once only.
    assert.equal(db.prepare("select count(*) c from local_notification_jobs where event_type='inventory.low_stock'").get().c, 1);
    assert.equal(db.prepare("select low_stock_alerted from local_stock where tenant_id=? and warehouse_id='w1' and variant_id='v1'").get(TENANT).low_stock_alerted, 1);
    const outbox = db.prepare("select event_type, entity_id from sync_outbox where status in ('pending','error') order by created_at").all();
    assert.deepEqual(outbox.filter((r) => r.event_type === "pos.invoice.created").map((r) => r.entity_id), [first.id]); // sale is queued once
    assert.equal(outbox.filter((r) => r.event_type.startsWith("notification.")).length, 0); // notifications stay local
    const log = db.prepare("select * from activity_logs where action='accounting.auto_posting.posted'").all();
    assert.equal(log.length, 1);
    assert.equal(log[0].actor_name, "مدير المحل");
    assert.equal(log[0].actor_role, "manager");
    assert.ok(log[0].details_json.includes(first.id));
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("payroll links: advance deduction, auto journal, voucher and deterministic outbox event", () => {
  const { dir, db } = tmpDb();
  try {
    const cash = add(db, "accounting.accounts", { code: "101", name: "الصندوق", type: "asset", normal_balance: "debit" }, ACTOR);
    const expense = add(db, "accounting.accounts", { code: "501", name: "الرواتب", type: "expense", normal_balance: "debit" }, ACTOR);
    add(db, "accounting.auto-posting", {
      name: "راتب", trigger_type: "hr.payroll", debit_account_id: expense.id, credit_account_id: cash.id, is_active: true,
    }, ACTOR);
    const emp = add(db, "hr.employees", { full_name: "سارة", employee_code: "E1", base_salary: 20000, currency_code: "SYP" }, ACTOR);
    const adv1 = add(db, "hr.advances", { employee_id: emp.id, amount: 1500, currency_code: "SYP", status: "approved", note: "سلفة" }, ACTOR);
    const adv2 = add(db, "hr.advances", { employee_id: emp.id, amount: 500, currency_code: "SYP", status: "approved", note: "سلفة 2" }, ACTOR);

    const body = { employee_id: emp.id, period: "2026-12", bonus: 1000, deduction: 500, voucher_account_id: cash.id };
    const first = applyModuleAction(db, "hr.payroll", body, ACTOR, TENANT);
    assert.equal(first.net, 20000 + 1000 - 500 - 2000);
    assert.equal(first.advances_total, 2000);
    assert.ok(first.journal_entry_id);
    assert.ok(first.voucher_id);
    assert.equal(db.prepare("select status, deducted_amount, payroll_run_id from local_hr_advances where id=?").get(adv1.id).status, "repaid");
    assert.equal(db.prepare("select status, deducted_amount, payroll_run_id from local_hr_advances where id=?").get(adv2.id).payroll_run_id, first.id);
    assert.equal(db.prepare("select count(*) c from local_journal_entries where source_id=?").get(first.id).c, 1);
    assert.equal(db.prepare("select count(*) c from local_vouchers where source_id=?").get(first.id).c, 1);
    const evt = db.prepare("select * from sync_outbox where event_type='hr.payroll.posted'").get();
    assert.equal(evt.id, `hr_payroll:${first.id}`);
    assert.equal(JSON.parse(evt.payload_json).idempotency_key, first.id);

    const dup = applyModuleAction(db, "hr.payroll", body, ACTOR, TENANT);
    assert.equal(dup.duplicate, true);
    assert.equal(dup.id, first.id);
    assert.equal(db.prepare("select count(*) c from local_hr_payroll_runs").get().c, 1);
    assert.equal(db.prepare("select count(*) c from local_vouchers").get().c, 1);
    assert.equal(db.prepare("select coalesce(sum(deducted_amount),0) s from local_hr_advances").get().s, 2000);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CRM quote links: status activity and quote-to-sale conversion are idempotent", () => {
  const { dir, db } = tmpDb();
  try {
    const variant = add(db, "catalog.products", { name: "كريم", sku: "CR-1", price: 1500, cost: 900 }, ACTOR);
    const quote = add(db, "crm.quotes", { no: "Q-7", amount: 1500, status: "draft", contact_id: "c1" }, ACTOR);
    updateModuleRow(db, "crm.quotes", quote.id, { status: "accepted" }, ACTOR);
    assert.equal(db.prepare("select count(*) c from local_crm_activities where entity_id=? and kind='quote'").get(quote.id).c, 1);

    const res = applyModuleAction(db, "crm.quote.to-sale", {
      quote_id: quote.id, variant_id: variant.id, qty: 1, unit_price: 1500,
    }, ACTOR, TENANT);
    assert.equal(res.ok, true);
    assert.equal(res.total, 1500);
    const again = applyModuleAction(db, "crm.quote.to-sale", {
      quote_id: quote.id, variant_id: variant.id, qty: 1, unit_price: 1500,
    }, ACTOR, TENANT);
    assert.equal(again.duplicate, true);
    assert.equal(again.sale_id, res.sale_id);
    assert.equal(db.prepare("select count(*) c from local_sales").get().c, 1);
    assert.equal(db.prepare("select converted_sale_id from local_crm_quotes where id=?").get(quote.id).converted_sale_id, res.sale_id);
    assert.equal(db.prepare("select count(*) c from local_crm_activities where entity_id=? and kind='quote'").get(quote.id).c, 2);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("cloud capability detection and selective module sync against a mock REST endpoint", { timeout: 20000 }, async () => {
  const { dir, db } = tmpDb();
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const received = { caps: [], upserts: [] };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, base);
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const send = (status, data) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
      if (u.pathname === "/auth/v1/token") {
        return send(200, { access_token: "test-token", refresh_token: "refresh", expires_in: 3600, user: { id: "auth-1" } });
      }
      if (u.pathname.startsWith("/rest/v1/")) {
        if (u.pathname === "/rest/v1/accounts" && req.method === "POST") { received.upserts.push(JSON.parse(body)); return send(201, []); }
        if (u.pathname.includes("/accounts")) { received.caps.push("accounts"); return send(200, []); }
        if (u.pathname.includes("/crm_contacts")) { received.caps.push("crm_contacts"); return send(404, { message: "Could not find the table 'public.crm_contacts' in the schema cache" }); }
        if (u.pathname.includes("/hr_employees")) { received.caps.push("hr_employees"); return send(403, { message: "new row violates row-level security policy" }); }
        if (u.pathname.includes("/product_variants")) { received.caps.push("product_variants"); return send(200, []); }
        if (u.pathname.includes("/stock_items")) { received.caps.push("stock_items"); return send(200, []); }
        if (u.pathname.includes("/notifications_templates")) { received.caps.push("notifications_templates"); return send(404, { message: "PGRST205 table missing" }); }
      }
      send(404, { message: "not found" });
    });
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  process.env.SUPABASE_URL = base;
  process.env.SUPABASE_ANON_KEY = "test-anon-key";
  try {
    const cfg = { supabaseUrl: base, supabaseAnonKey: "test-anon-key", deviceId: "test" };
    saveSession(db, { access_token: "test-token", refresh_token: "refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, user_id: "auth-1", email: "mgr@test" });
    const caps = await detectCapabilities(cfg, db, { force: true });
    const byGroup = Object.fromEntries(caps.map((c) => [c.group, c.state]));
    assert.equal(byGroup.accounting, "available");
    assert.equal(byGroup.crm, "local_only");
    assert.equal(byGroup.hr, "unauthorized");
    assert.equal(byGroup.notifications, "local_only");
    assert.equal(byGroup.catalog, "available");
    assert.equal(byGroup.inventory, "available");

    add(db, "accounting.accounts", { code: "101", name: "الصندوق", type: "asset", normal_balance: "debit" }, ACTOR);
    add(db, "crm.contacts", { name: "عميل", type: "customer" }, ACTOR);
    const res = await pushOutbox(cfg, db);
    const modEvents = res.results.filter((r) => r.id.startsWith("mod_sync:"));
    assert.ok(modEvents.length >= 2);
    const accountEvent = modEvents.find((r) => r.id.includes("accounting.accounts"));
    const crmEvent = modEvents.find((r) => r.id.includes("crm.contacts"));
    assert.equal(accountEvent.status, "synced");
    assert.equal(crmEvent.status, "skipped_local_only");
    assert.equal(received.upserts.length, 1);
    const sent = received.upserts[0];
    assert.equal(sent.tenant_id, TENANT);
    assert.match(sent.id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(sent.id, deterministicUuid(TENANT, "accounting.accounts", db.prepare("select id from local_accounts").get().id));
    assert.equal(db.prepare("select count(*) c from conflicts").get().c, 0);
    assert.equal(db.prepare("select local_dirty from local_accounts").get().local_dirty, 0);
  } finally {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    server.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
