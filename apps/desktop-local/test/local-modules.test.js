import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TENANT = "88888888-8888-4888-8888-888888888888";
const BRANCH = "99999999-9999-4999-8999-999999999999";
const WAREHOUSE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WAREHOUSE2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

async function waitForHealth(base, proc, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) throw new Error("server exited: " + proc.exitCode);
    try { const r = await fetch(base + "/api/health"); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("server did not start");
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

test("local business modules: CRUD, inventory/accounting/HR actions, RBAC and LOG", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-modules-"));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [path.resolve(__dirname, "../src/server.js")], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      TADBER_DESKTOP_PORT: String(port),
      TADBER_DB_PATH: path.join(dir, "pos.sqlite"),
      TADBER_ACTIVATION_PUBLIC_KEY_SPKI: spki,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  proc.stderr.on("data", (d) => { stderr += d.toString(); });

  const call = async (p, { method = "GET", token, body } = {}) => {
    const headers = { "Content-Type": "application/json" };
    if (token) headers["x-tadber-session"] = token;
    const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  try {
    await waitForHealth(base, proc);
    const mgr = await call("/api/setup/manager", { method: "POST", body: {
      username: "owner", display_name: "مدير المحل", password: "pass1234",
    } });
    const mgrToken = mgr.data.token;
    const bodyKey = "TDBR1." + Buffer.from(JSON.stringify({
      kid: crypto.randomUUID(), tid: TENANT, plan: "standard", max_users: 5, exp: "2099-12-31",
    })).toString("base64url");
    const key = bodyKey + "." + crypto.sign(null, Buffer.from(bodyKey), privateKey).toString("base64url");
    assert.equal((await call("/api/setup/activate", { method: "POST", token: mgrToken, body: { key } })).status, 200);
    assert.equal((await call("/api/setup/config", { method: "POST", token: mgrToken, body: {
      business_type: "cosmetics", country: "SY", currency_code: "SYP",
      branch_id: BRANCH, warehouse_id: WAREHOUSE, tax_enabled: false,
    } })).status, 200);
    assert.equal((await call("/api/setup/extra-users", { method: "POST", token: mgrToken, body: { skip: true } })).status, 200);
    assert.equal((await call("/api/users", { method: "POST", token: mgrToken, body: {
      username: "cash1", display_name: "كاشير المحل", password: "pass1234", role: "cashier",
    } })).status, 200);
    const cash = await call("/api/auth/login", { method: "POST", body: { username: "cash1", password: "pass1234" } });
    const cashToken = cash.data.token;

    // Meta: manager sees all groups; cashier sees only allowed modules
    const meta = await call("/api/modules/meta", { token: mgrToken });
    assert.equal(meta.status, 200);
    const ids = meta.data.modules.map((m) => m.id);
    for (const required of ["catalog.products", "inventory.stock", "accounting.accounts", "crm.contacts", "hr.employees", "notifications.templates"]) {
      assert.ok(ids.includes(required), `missing module ${required}`);
    }
    assert.ok(meta.data.actions.length >= 9);
    const cashMeta = await call("/api/modules/meta", { token: cashToken });
    assert.equal(cashMeta.status, 200);
    assert.ok(!cashMeta.data.modules.some((m) => m.group === "accounting"));
    assert.equal(cashMeta.data.actions.length, 0);

    // Editable CRUD + LOG attribution
    const cat = await call("/api/modules/catalog.categories", { method: "POST", token: mgrToken, body: { name: "صبغات" } });
    assert.equal(cat.status, 200);
    const patch = await call("/api/modules/catalog.categories/" + encodeURIComponent(cat.data.item.id), {
      method: "PATCH", token: mgrToken, body: { name: "صبغات الشعر" },
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.data.item.name, "صبغات الشعر");
    assert.equal((await call("/api/modules/catalog.categories", { method: "POST", token: cashToken, body: { name: "x" } })).status, 403);
    assert.equal((await call("/api/modules/accounting.accounts", { token: cashToken })).status, 403);

    // Warehouses & products
    const wh1 = await call("/api/modules/inventory.warehouses", { method: "POST", token: mgrToken, body: { name: "المستودع الرئيسي", code: "MAIN", is_default: true } });
    const wh2 = await call("/api/modules/inventory.warehouses", { method: "POST", token: mgrToken, body: { name: "الفرع", code: "BR" } });
    const prod = await call("/api/modules/catalog.products", { method: "POST", token: mgrToken, body: { name: "شامبو", sku: "SH-1", price: 1200, cost: 800, min_qty: 5 } });
    assert.equal(prod.status, 200);
    const variantId = prod.data.item.id;

    // Inventory actions: opening -> adjust -> transfer -> count
    const act = async (id, body) => call("/api/modules/actions/" + id, { method: "POST", token: mgrToken, body });
    assert.equal((await act("inventory.opening", { warehouse_id: wh1.data.item.id, variant_id: variantId, qty: 10, unit_cost: 800 })).status, 200);
    assert.equal((await act("inventory.adjust", { warehouse_id: wh1.data.item.id, variant_id: variantId, qty: 2 })).status, 200);
    assert.equal((await act("inventory.transfer", { from_warehouse_id: wh1.data.item.id, to_warehouse_id: wh2.data.item.id, variant_id: variantId, qty: 4 })).status, 200);
    assert.equal((await act("inventory.count", { warehouse_id: wh2.data.item.id, variant_id: variantId, counted_qty: 5 })).status, 200);

    const stock = await call("/api/modules/inventory.stock", { token: mgrToken });
    assert.equal(stock.status, 200);
    const byWh = Object.fromEntries(stock.data.items.filter((x) => x.name === "شامبو").map((x) => [x.warehouse, x.on_hand_qty]));
    assert.equal(byWh["المستودع الرئيسي"], 8);
    assert.equal(byWh["الفرع"], 5);
    const movements = await call("/api/modules/inventory.movements", { token: mgrToken });
    assert.equal(movements.status, 200);
    assert.ok(movements.data.items.length >= 6);
    assert.equal((await act("inventory.transfer", { from_warehouse_id: wh1.data.item.id, to_warehouse_id: wh2.data.item.id, variant_id: variantId, qty: 999 })).status, 400);
    assert.equal((await call("/api/modules/actions/inventory.adjust", { method: "POST", token: cashToken, body: { warehouse_id: wh1.data.item.id, variant_id: variantId, qty: 1 } })).status, 403);

    // Accounting: chart of accounts + voucher + journal
    const cashAcc = await call("/api/modules/accounting.accounts", { method: "POST", token: mgrToken, body: { code: "101", name: "الصندوق", type: "asset", normal_balance: "debit" } });
    const salesAcc = await call("/api/modules/accounting.accounts", { method: "POST", token: mgrToken, body: { code: "401", name: "المبيعات", type: "revenue", normal_balance: "credit" } });
    assert.equal((await act("accounting.voucher", { type: "receipt", account_id: cashAcc.data.item.id, amount: 500 })).status, 200);
    assert.equal((await act("accounting.journal", { debit_account_id: cashAcc.data.item.id, credit_account_id: salesAcc.data.item.id, amount: 300 })).status, 200);
    const voucherRows = await call("/api/modules/accounting.vouchers", { token: mgrToken });
    assert.equal(voucherRows.data.items.length, 1);
    assert.equal(voucherRows.data.items[0].account, "الصندوق");
    const journalRows = await call("/api/modules/accounting.journals", { token: mgrToken });
    assert.equal(journalRows.data.items.length, 1);
    const reports = await call("/api/modules/accounting.reports", { token: mgrToken });
    assert.equal(Number(reports.data.items.find((x) => x.code === "101").balance), 800);

    // CRM & HR
    const contact = await call("/api/modules/crm.contacts", { method: "POST", token: mgrToken, body: { name: "عميل تجريبي", phone: "0910000000", type: "customer" } });
    assert.equal(contact.status, 200);
    assert.equal((await call("/api/modules/crm.leads", { method: "POST", token: mgrToken, body: { title: "طلب جملة", contact_id: contact.data.item.id } })).status, 200);
    const emp = await call("/api/modules/hr.employees", { method: "POST", token: mgrToken, body: { full_name: "سارة", base_salary: 20000 } });
    assert.equal(emp.status, 200);
    assert.equal((await act("hr.attendance.in", { employee_id: emp.data.item.id, method: "qr" })).status, 200);
    assert.equal((await act("hr.attendance.in", { employee_id: emp.data.item.id })).status, 409);
    assert.equal((await act("hr.attendance.out", { employee_id: emp.data.item.id })).status, 200);
    assert.equal((await act("hr.payroll", { employee_id: emp.data.item.id, period: "2026-12", bonus: 1000, deduction: 500 })).data.net, 20500);

    // Notifications local queue
    assert.equal((await call("/api/modules/notifications.templates", { method: "POST", token: mgrToken, body: { code: "sale_receipt", channel: "whatsapp", body: "شكرًا لشرائك" } })).status, 200);

    // LOG recorded manager actions with actor name/role
    const audit = await call("/api/audit", { token: mgrToken });
    const actions = audit.data.items.map((x) => x.action);
    for (const a of ["catalog.categories.created", "catalog.categories.updated", "inventory.movement.opening", "inventory.transfer.completed", "accounting.voucher.receipt", "hr.attendance.clock_in", "hr.payroll.recorded"]) {
      assert.ok(actions.includes(a), `missing audit action ${a}`);
    }
    const moduleLogs = audit.data.items.filter((x) =>
      ["catalog.", "inventory.", "accounting.", "crm.", "hr.", "notifications."].some((p) => x.action.startsWith(p)));
    assert.ok(moduleLogs.length >= 15);
    assert.ok(moduleLogs.every((x) => x.actor_name === "مدير المحل" && x.actor_role === "manager"));
  } finally {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(dir, { recursive: true, force: true });
    if (stderr) console.error(stderr);
  }
});
