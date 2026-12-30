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

test("P4 accounting: compound balanced journal, trial balance and account ledger", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-p4-"));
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

    const mkAcc = async (code, name, type) => {
      const r = await call("/api/modules/accounting.accounts", { method: "POST", token: mgrToken, body: { code, name, type } });
      assert.equal(r.status, 200);
      return r.data.item.id;
    };
    const cash = await mkAcc("101", "الصندوق", "asset");
    const bank = await mkAcc("102", "المصرف", "asset");
    const sales = await mkAcc("401", "المبيعات", "revenue");
    const expense = await mkAcc("501", "المصروفات", "expense");

    // Simple journal: cash 300 / sales 300
    assert.equal((await act("accounting.journal", { debit_account_id: cash, credit_account_id: sales, amount: 300 }, mgrToken)).status, 200);

    // Compound journal: 2 pairs sharing one entry number, total 300 (expense paid from cash+bank)
    const compound = await act("accounting.journal.compound", {
      entry_date: new Date().toISOString().slice(0, 10),
      description: "قيد مركّب تجريبي",
      debit_account_id_1: expense, credit_account_id_1: cash, amount_1: 200,
      debit_account_id_2: expense, credit_account_id_2: bank, amount_2: 100,
    }, mgrToken);
    assert.equal(compound.status, 200);
    assert.equal(compound.data.line_count, 2);
    assert.equal(compound.data.total_debit, 300);
    assert.equal(compound.data.total_credit, 300);

    const journals = await call("/api/modules/accounting.journals", { token: mgrToken });
    assert.equal(journals.data.items.length, 3);
    assert.equal(journals.data.items.filter((j) => j.no === compound.data.no).length, 2);

    // Invalid compound must roll back atomically (no rows, no balance changes)
    const invalid = await act("accounting.journal.compound", {
      debit_account_id_1: cash, credit_account_id_1: cash, amount_1: 50,
    }, mgrToken);
    assert.equal(invalid.status, 400);
    const journalsAfter = await call("/api/modules/accounting.journals", { token: mgrToken });
    assert.equal(journalsAfter.data.items.length, 3);

    // Standalone receipt voucher (legacy single-account adjustment) is reported separately from double-entry
    assert.equal((await act("accounting.voucher", { type: "receipt", account_id: cash, amount: 500 }, mgrToken)).status, 200);

    const report = await call("/api/reports/summary", { token: mgrToken });
    assert.equal(report.status, 200);
    assert.equal(report.data.accounting.trial_balance.balanced, true);
    assert.equal(report.data.accounting.trial_balance.total_debit, 600);
    assert.equal(report.data.accounting.trial_balance.total_credit, 600);
    assert.equal(report.data.accounting.income_statement.total_revenue, 300);
    assert.equal(report.data.accounting.income_statement.total_expenses, 300);
    assert.equal(report.data.accounting.income_statement.net_income, 0);
    // Legacy single-account voucher creates an intentional imbalance signal (no offsetting double-entry).
    assert.equal(report.data.accounting.balance_sheet.balanced, false);
    assert.ok(Math.abs(report.data.accounting.balance_sheet.assets - 500) < 0.01, 'assets should reflect posted account balances');
    assert.equal(report.data.kpis.receivables_due, 0);
    assert.ok(Array.isArray(report.data.tables.customer_statements));
    assert.ok(Array.isArray(report.data.tables.aging));
    for (const id of ["journal.balanced", "journal.compound_balanced", "journal.accounts_attributed", "accounting.trial_balance", "accounting.income_statement"]) {
      const chk = report.data.consistency.checks.find((c) => c.id === id);
      assert.ok(chk && chk.ok, `check ${id} expected ok, got ${JSON.stringify(chk)}`);
    }
    const bsChk = report.data.consistency.checks.find((c) => c.id === "accounting.balance_sheet");
    assert.ok(bsChk && bsChk.ok === false, 'balance sheet should flag legacy single-sided voucher');
    const tbCash = report.data.tables.trial_balance.find((x) => x.id === cash);
    assert.equal(tbCash.period_debit, 300);
    assert.equal(tbCash.period_credit, 200);
    assert.equal(tbCash.voucher_delta, 500);
    assert.equal(tbCash.closing_balance, 600);
    assert.equal(tbCash.opening_balance, 0);
    const tbExpense = report.data.tables.trial_balance.find((x) => x.id === expense);
    assert.equal(tbExpense.period_debit, 300);
    assert.equal(tbExpense.closing_balance, 300);
    assert.ok(report.data.tables.journal_lines.some((l) => l.no === compound.data.no && l.debit_account === "المصروفات" && l.credit_account === "الصندوق"));

    // Account ledger: chronological running balance from opening to closing
    const ledger = await call("/api/reports/account-ledger?account_id=" + encodeURIComponent(cash), { token: mgrToken });
    assert.equal(ledger.status, 200);
    assert.equal(ledger.data.opening_balance, 0);
    assert.equal(ledger.data.closing_balance, 600);
    assert.equal(ledger.data.entries.length, 3); // 2 journals + 1 voucher
    assert.equal(ledger.data.entries.at(-1).balance, 600);
    assert.equal((await call("/api/reports/account-ledger?account_id=missing", { token: mgrToken })).status, 404);

    // Closed period blocks new postings (period close / إقفال فترة)
    const today = new Date().toISOString().slice(0, 10);
    const period = await call("/api/modules/accounting.periods", { method: "POST", token: mgrToken, body: { name: "فترة مغلقة", start_date: today, end_date: today, status: "closed" } });
    assert.equal(period.status, 200);
    assert.equal((await act("accounting.voucher", { type: "receipt", account_id: cash, amount: 10 }, mgrToken)).status, 409);
    assert.equal((await act("accounting.journal", { debit_account_id: cash, credit_account_id: sales, amount: 10 }, mgrToken)).status, 409);
    assert.equal((await act("accounting.journal.compound", { debit_account_id_1: cash, credit_account_id_1: sales, amount_1: 10 }, mgrToken)).status, 409);

    // Cashier cannot read ledger or full accounting report
    assert.equal((await call("/api/reports/account-ledger?account_id=" + encodeURIComponent(cash), { token: cashToken })).status, 403);
    const limited = await call("/api/reports/summary", { token: cashToken });
    assert.equal(limited.status, 200);
    assert.equal(limited.data.limited, true);
    assert.equal(limited.data.accounting, undefined);

    // Activity log attributes compound posting to manager
    const logs = await call("/api/audit", { token: mgrToken });
    assert.ok(logs.data.items.some((l) => l.action === "accounting.journal.compound.posted" && l.actor_name === "مدير المحل" && l.actor_role === "manager"));
  } finally {
    if (proc.exitCode === null) {
      const exited = new Promise((r) => proc.once("exit", r));
      proc.kill();
      await exited;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
