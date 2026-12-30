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

const dayOffset = (n) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

test("P5 reports: local supplier payables, AP aging, period guard and final accounting close", { timeout: 40000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-p5-"));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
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
  const act = (id, body, token) => call("/api/modules/actions/" + id, { method: "POST", token, body });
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
    const cashToken = (await call("/api/auth/login", { method: "POST", body: { username: "cash1", password: "pass1234" } })).data.token;

    // Cashier cannot see or write supplier/AP modules.
    const cashMeta = await call("/api/modules/meta", { token: cashToken });
    assert.ok(!cashMeta.data.modules.some((m) => m.id.startsWith("purchases.")));
    assert.equal((await call("/api/modules/purchases.suppliers", { method: "POST", token: cashToken, body: { name: "X" } })).status, 403);
    assert.equal((await act("purchases.payment", { supplier_id: "x", amount: 10 }, cashToken)).status, 403);

    const create = async (mod, body) => {
      const r = await call("/api/modules/" + mod, { method: "POST", token: mgrToken, body });
      assert.equal(r.status, 200, `${mod}: ${JSON.stringify(r.data)}`);
      return r.data.item;
    };
    const supplier = await create("purchases.suppliers", { name: "مورد التجميل", phone: "0910000000", opening_balance: 50 });
    const b1 = await create("purchases.bills", { no: "B-1", supplier_id: supplier.id, bill_date: dayOffset(-105), due_date: dayOffset(-100), total: 500, currency_code: "SYP" });
    const b2 = await create("purchases.bills", { no: "B-2", supplier_id: supplier.id, bill_date: dayOffset(-50), due_date: dayOffset(-45), total: 300, currency_code: "SYP" });
    await create("purchases.bills", { no: "B-3", supplier_id: supplier.id, bill_date: dayOffset(-5), due_date: dayOffset(10), total: 200, currency_code: "SYP" });

    // FIFO payment (400 -> b1), then explicit bill payment (100 -> b2).
    assert.equal((await act("purchases.payment", {
      supplier_id: supplier.id, amount: 400, payment_date: dayOffset(-2), method_name: "sham_cash",
    }, mgrToken)).status, 200);
    assert.equal((await act("purchases.payment", {
      supplier_id: supplier.id, bill_id: b2.id, amount: 100, payment_date: dayOffset(-1), method_name: "cash",
    }, mgrToken)).status, 200);

    const r = await call("/api/reports/summary?to=" + dayOffset(0), { token: mgrToken });
    assert.equal(r.status, 200);
    const p = r.data.payables;
    assert.equal(p.total_due, 550); // 50 opening + 1000 bills - 500 payments
    assert.equal(p.overdue_due, 300); // b1 100 + b2 200
    assert.equal(p.summary.bills_count, 3);
    assert.equal(p.summary.payments_count, 2);
    assert.equal(p.summary.allocated_total, 500);
    assert.equal(p.rows.length, 3);
    assert.equal(p.rows.find((x) => x.no === "B-1").due, 100);
    assert.equal(p.rows.find((x) => x.no === "B-2").due, 200);
    assert.equal(p.rows.find((x) => x.no === "B-3").due, 200);
    assert.equal(p.rows.find((x) => x.no === "B-3").overdue, false);
    assert.equal(p.statements[0].due, 550);
    assert.equal(r.data.kpis.payables_due, 550);
    assert.equal(r.data.kpis.suppliers_count, 1);
    assert.equal(r.data.consistency.ok, true, JSON.stringify(r.data.consistency.checks.filter((c) => !c.ok)));

    // Cashier report subset never exposes supplier payables.
    const cashReport = await call("/api/reports/summary", { token: cashToken });
    assert.equal(cashReport.data.limited, true);
    assert.equal(cashReport.data.payables, undefined);

    // Accounting accounts + journals before closing the period.
    const mkAcc = async (code, name, type) => (await create("accounting.accounts", { code, name, type })).id;
    const cash = await mkAcc("101", "الصندوق", "asset");
    const revenue = await mkAcc("401", "المبيعات", "revenue");
    const expense = await mkAcc("501", "المصروفات", "expense");
    const retained = await mkAcc("301", "الأرباح المحتجزة", "equity");
    const today = dayOffset(0);
    assert.equal((await act("accounting.journal", { entry_date: today, debit_account_id: cash, credit_account_id: revenue, amount: 700 }, mgrToken)).status, 200);
    assert.equal((await act("accounting.journal", { entry_date: today, debit_account_id: expense, credit_account_id: cash, amount: 250 }, mgrToken)).status, 200);

    // Close accounting period -> new supplier bills/payments are blocked.
    const period = await create("accounting.periods", {
      name: "فترة ديسمبر", start_date: dayOffset(-1), end_date: dayOffset(1), status: "closed",
    });
    const blockedBill = await call("/api/modules/purchases.bills", { method: "POST", token: mgrToken, body: {
      no: "B-4", supplier_id: supplier.id, bill_date: today, due_date: today, total: 10,
    } });
    assert.equal(blockedBill.status, 409);
    const blockedPayment = await act("purchases.payment", { supplier_id: supplier.id, amount: 10, payment_date: today }, mgrToken);
    assert.equal(blockedPayment.status, 409);

    // Final accounting close: revenue/expense -> retained earnings.
    const close = await act("accounting.close-period", { period_id: period.id, retained_earnings_account_id: retained }, mgrToken);
    assert.equal(close.status, 200, JSON.stringify(close.data));
    assert.equal(close.data.line_count, 2);
    assert.equal(close.data.total_debit, 950);
    assert.equal(close.data.net_income, 450);
    const again = await act("accounting.close-period", { period_id: period.id, retained_earnings_account_id: retained }, mgrToken);
    assert.equal(again.data.duplicate, true);

    const after = await call("/api/reports/summary?to=" + today, { token: mgrToken });
    assert.equal(after.data.consistency.ok, true, JSON.stringify(after.data.consistency.checks.filter((c) => !c.ok)));
    assert.equal(after.data.accounting.closing.posted, true);
    assert.equal(after.data.accounting.closing.entry_count, 2);
    assert.equal(after.data.accounting.closing.net_income, 450);
    assert.equal(after.data.accounting.closing.balanced, true);
    // Closing entries must not erase the income statement of the period.
    assert.equal(after.data.accounting.income_statement.total_revenue, 700);
    assert.equal(after.data.accounting.income_statement.total_expenses, 250);
    assert.equal(after.data.accounting.income_statement.net_income, 450);
    assert.equal(after.data.accounting.trial_balance.balanced, true);

    const ledger = await call("/api/reports/account-ledger?account_id=" + retained + "&to=" + today, { token: mgrToken });
    assert.equal(ledger.status, 200);
    assert.ok(ledger.data.entries.some((e) => e.kind === "closing"));
    assert.ok(Math.abs(ledger.data.entries[ledger.data.entries.length - 1].balance - ledger.data.closing_balance) < 0.01);

    const logs = await call("/api/audit", { token: mgrToken });
    const actions = (logs.data.items || logs.data.logs || []).map((x) => x.action);
    assert.ok(actions.includes("purchases.suppliers.created"));
    assert.ok(actions.includes("purchases.payment.recorded"));
    assert.ok(actions.includes("accounting.period_closed"));
  } finally {
    if (proc.exitCode === null) {
      const exited = new Promise((r) => proc.once("exit", r));
      proc.kill();
      await exited;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
