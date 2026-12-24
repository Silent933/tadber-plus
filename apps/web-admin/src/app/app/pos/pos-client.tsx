"use client";

import { useEffect, useMemo, useState } from "react";
import { openShiftAction, closeShiftAction, postSaleAction, createReturnAction, zReportAction } from "./actions";
import { asMoney, errMsg, isOnline, newIdempotencyKey } from "./_lib";
import { enqueueOutboxEvent, readOutbox } from "@/components/sync/outbox";
import type { SaleVariant } from "./_catalog";
import type { PosShiftRow } from "./_data";

type Branch = { id: string; name: string | null };
type Warehouse = { id: string; name_ar: string | null; code: string | null; branch_id: string | null };
type PaymentMethod = { id: string; name: string | null; type: string | null };
type Terminal = { id: string; code: string; name: string | null; branch_id: string | null; warehouse_id: string | null };

type CartLine = { variant: SaleVariant; qty: number; unit_price: number; discount: number; tax: number };
type PayLine = { method_id: string; method_name: string; amount: string };

const box: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const row: React.CSSProperties = { display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,160px),1fr))", alignItems: "end" };
const label: React.CSSProperties = { display: "grid", gap: 5, fontSize: 13 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "8px 10px", fontSize: 14, width: "100%" };
const primary: React.CSSProperties = { border: 0, borderRadius: 8, padding: "9px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 13 };
const ghost: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "7px 11px", background: "#fff", cursor: "pointer", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", fontSize: 12, color: "#666", padding: "5px 6px", borderBottom: "1px solid #eee" };
const td: React.CSSProperties = { padding: "6px", borderBottom: "1px solid #f3f3f0", fontSize: 13 };
const msg = (ok: boolean): React.CSSProperties => ({ fontSize: 12, margin: "6px 0 0", color: ok ? "#1f6f43" : "#b42318" });

export function PosClient(props: {
  branches: Branch[];
  warehouses: Warehouse[];
  paymentMethods: PaymentMethod[];
  terminals: Terminal[];
  shift: PosShiftRow | null;
  variants: SaleVariant[];
  invoices: any[];
  warnings: string[];
}) {
  const [tab, setTab] = useState<"sale" | "return" | "close">("sale");
  const [busy, setBusy] = useState(false);
  const [drawerBusy, setDrawerBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [online, setOnline] = useState(isOnline());
  const [pending, setPending] = useState(() => readOutbox().filter((e) => e.status !== "synced").length);
  const [receipt, setReceipt] = useState<any>(null);

  // Shift open
  const defaultTerminal = props.terminals[0];
  const [branchId, setBranchId] = useState(defaultTerminal?.branch_id || props.branches[0]?.id || "");
  const [terminalId, setTerminalId] = useState(defaultTerminal?.id || "");
  const [openingCash, setOpeningCash] = useState("0");
  const [closeCash, setCloseCash] = useState("");
  const [shiftNote, setShiftNote] = useState("");

  // Sale
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [payments, setPayments] = useState<PayLine[]>([]);
  const [allowNegative, setAllowNegative] = useState(false);
  const [saleNote, setSaleNote] = useState("");

  // Return
  const [returnInvoiceId, setReturnInvoiceId] = useState(props.invoices[0]?.id || "");
  const [returnLines, setReturnLines] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState("");
  const [refundMethod, setRefundMethod] = useState(props.paymentMethods[0]?.name || "cash");
  const [zReport, setZReport] = useState<any>(null);

  const currency = props.variants.find((v) => v.price != null)?.currency_code || "USD";
  const selectedTerminal = props.terminals.find((t) => t.id === terminalId) || null;
  const saleWarehouses = useMemo(
    () => props.warehouses.filter((w) => !selectedTerminal?.warehouse_id || w.id === selectedTerminal.warehouse_id),
    [props.warehouses, selectedTerminal],
  );
  const warehouseId = saleWarehouses[0]?.id || props.warehouses[0]?.id || "";
  const unitPrice = (v: SaleVariant) => (v.price != null ? v.price : 0);
  const subtotal = cart.reduce((s, l) => s + l.qty * l.unit_price - l.discount + l.tax, 0);
  const paid = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const due = Math.round((subtotal - paid) * 100) / 100;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? props.variants.filter((v) =>
      v.product_name.toLowerCase().includes(q) || v.variant_name.toLowerCase().includes(q) ||
      v.barcode.toLowerCase().includes(q) || v.sku.toLowerCase().includes(q)
    ) : props.variants;
    return list.slice(0, 120);
  }, [props.variants, search]);

  function addToCart(v: SaleVariant) {
    setCart((prev) => {
      const found = prev.find((l) => l.variant.variant_id === v.variant_id);
      if (found) return prev.map((l) => l.variant.variant_id === v.variant_id ? { ...l, qty: l.qty + 1 } : l);
      return [...prev, { variant: v, qty: 1, unit_price: unitPrice(v), discount: 0, tax: 0 }];
    });
  }
  function patchCart(index: number, patch: Partial<CartLine>) {
    setCart((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }
  function addPayment() {
    const m = props.paymentMethods[0];
    setPayments((prev) => [...prev, { method_id: m?.id || "", method_name: m?.name || "cash", amount: "" }]);
  }
  function markConnection() {
    const now = isOnline();
    setOnline(now);
    setPending(readOutbox().filter((e) => e.status !== "synced").length);
    return now;
  }

  async function doOpenShift() {
    setBusy(true); setMessage(null);
    try {
      const fd = new FormData();
      fd.set("branch_id", branchId); fd.set("terminal_id", terminalId); fd.set("opening_cash", openingCash);
      fd.set("note", shiftNote); fd.set("idempotency_key", newIdempotencyKey());
      const res = await openShiftAction({}, fd);
      setMessage({ ok: !res.error, text: res.error || res.success || "" });
    } catch (e) { setMessage({ ok: false, text: errMsg(e) }); }
    finally { setBusy(false); }
  }

  async function doCloseShift() {
    if (!props.shift) return;
    setBusy(true); setMessage(null);
    try {
      const fd = new FormData();
      fd.set("shift_id", props.shift.id); fd.set("closing_cash", closeCash); fd.set("note", shiftNote);
      fd.set("idempotency_key", newIdempotencyKey());
      const res = await closeShiftAction({}, fd);
      setMessage({ ok: !res.error, text: res.error || res.success || "" });
      if (!res.error) {
        const zfd = new FormData(); zfd.set("shift_id", props.shift.id);
        const z = await zReportAction({}, zfd);
        if (!z.error) setZReport(z.result);
      }
    } catch (e) { setMessage({ ok: false, text: errMsg(e) }); }
    finally { setBusy(false); }
  }

  async function doSaveSale() {
    if (cart.length === 0) { setMessage({ ok: false, text: "أضف صنفًا واحدًا على الأقل." }); return; }
    setBusy(true); setMessage(null);
    const payload = {
      branch_id: props.shift?.branch_id || branchId,
      warehouse_id: warehouseId,
      shift_id: props.shift?.id || null,
      currency_code: currency,
      exchange_rate: 1,
      note: saleNote || null,
      allow_negative: allowNegative,
      local_invoice_no: `L-${Date.now().toString().slice(-8)}`,
      lines: cart.map((l) => ({
        variant_id: l.variant.variant_id, unit_id: l.variant.unit_id, qty: l.qty,
        unit_price: l.unit_price, discount_amount: l.discount, tax_amount: l.tax,
      })),
      payments: payments.filter((p) => Number(p.amount) > 0).map((p) => ({
        method_id: p.method_id || null, method_name: p.method_name, amount: Number(p.amount),
      })),
    };
    const idem = newIdempotencyKey();
    if (!markConnection()) {
      enqueueOutboxEvent({
        id: idem, eventType: "pos.invoice.created", entityId: idem,
        payload: { ...payload, idempotency_key: idem, tenantLocal: true },
      });
      setPending(readOutbox().filter((e) => e.status !== "synced").length);
      setMessage({ ok: true, text: "لا يوجد اتصال. تم حفظ الفاتورة في Outbox للمزامنة لاحقًا." });
      setCart([]); setPayments([]);
      setBusy(false); return;
    }
    try {
      const fd = new FormData();
      fd.set("sale_json", JSON.stringify(payload)); fd.set("idempotency_key", idem);
      const res = await postSaleAction({}, fd);
      setMessage({ ok: !res.error, text: res.error || res.success || "" });
      if (!res.error) {
        setReceipt({ ...payload, idempotency_key: idem, result: res.result });
        setCart([]); setPayments([]); setSaleNote("");
      }
    } catch (e) { setMessage({ ok: false, text: errMsg(e) }); }
    finally { setBusy(false); }
  }

  async function openCashDrawer() {
    if (drawerBusy) return;
    const nav = navigator as unknown as { serial?: { requestPort: () => Promise<any> } };
    if (!nav.serial?.requestPort) {
      setMessage({ ok: false, text: "المتصفح لا يدعم فتح الدرج مباشرة. وصّل درج النقد عبر الطابعة/جسر محلي." });
      return;
    }
    if (!window.confirm("فتح درج النقد الآن؟")) return;
    setDrawerBusy(true);
    try {
      const b = new Uint8Array([27, 112, 0, 25, 250]);
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 9600 });
      const w = port.writable?.getWriter();
      if (w) { await w.write(b); w.releaseLock(); }
      await port.close();
      setMessage({ ok: true, text: "تم إرسال أمر فتح درج النقد (إن كان متصلًا)." });
    } catch {
      setMessage({ ok: false, text: "لم يتم فتح الدرج تلقائيًا. وصّل درج النقد عبر الطابعة/جسر محلي." });
    } finally { setDrawerBusy(false); }
  }

  async function doReturn() {
    if (!returnInvoiceId) { setMessage({ ok: false, text: "اختر الفاتورة الأصلية." }); return; }
    const lines = Object.entries(returnLines)
      .filter(([, q]) => Number(q) > 0)
      .map(([invoice_line_id, q]) => ({ invoice_line_id, qty: Number(q) }));
    if (lines.length === 0) { setMessage({ ok: false, text: "أدخل كمية مرتجعة أكبر من 0." }); return; }
    setBusy(true); setMessage(null);
    try {
      const fd = new FormData();
      fd.set("return_json", JSON.stringify({
        original_invoice_id: returnInvoiceId, shift_id: props.shift?.id || null,
        reason: returnReason, refund_method: refundMethod, currency_code: currency, lines,
      }));
      fd.set("idempotency_key", newIdempotencyKey());
      const res = await createReturnAction({}, fd);
      setMessage({ ok: !res.error, text: res.error || res.success || "" });
      if (!res.error) setReturnLines({});
    } catch (e) { setMessage({ ok: false, text: errMsg(e) }); }
    finally { setBusy(false); }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {props.warnings.length ? <div style={{ ...box, borderColor: "#e2c58a", background: "#fffdf5", fontSize: 12 }}>تنبيهات تحميل البيانات: {props.warnings.join(" | ")}</div> : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(["sale", "return", "close"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setTab(k)} style={{ ...ghost, background: tab === k ? "#eef6f1" : "#fff" }}>
            {k === "sale" ? "بيع سريع" : k === "return" ? "مرتجع" : "إقفال الوردية / Z"}
          </button>
        ))}
        <span style={{ marginInlineStart: "auto", fontSize: 12, color: online ? "#1f6f43" : "#b42318" }}>
          {online ? "متصل" : `غير متصل — ${pending} معلّق`}
        </span>
      </div>

      {!props.shift ? (
        <section style={box}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>فتح وردية</h2>
          <div style={row}>
            <label style={label}>الفرع
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} style={input}>
                {props.branches.map((b) => <option key={b.id} value={b.id}>{b.name || b.id.slice(0, 8)}</option>)}
              </select>
            </label>
            <label style={label}>الطرفية
              <select value={terminalId} onChange={(e) => { setTerminalId(e.target.value); const t = props.terminals.find((x) => x.id === e.target.value); if (t?.branch_id) setBranchId(t.branch_id); }} style={input} required>
                <option value="">اختر طرفية...</option>
                {props.terminals.map((t) => <option key={t.id} value={t.id}>{t.code}{t.name ? ` - ${t.name}` : ""}</option>)}
              </select>
            </label>
            <label style={label}>رصيد الافتتاح
              <input type="number" min="0" step="0.01" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} style={input} />
            </label>
            <label style={label}>ملاحظة
              <input value={shiftNote} onChange={(e) => setShiftNote(e.target.value)} style={input} />
            </label>
            <button type="button" onClick={doOpenShift} disabled={busy || !terminalId} style={primary}>فتح الوردية</button>
          </div>
          {message ? <p style={msg(message.ok)}>{message.text}</p> : null}
        </section>
      ) : (
        <section style={{ ...box, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 13 }}>
            <strong>وردية مفتوحة</strong> — بدأت {new Date(props.shift.opened_at).toLocaleString("en-GB")}
            <span style={{ color: "#666" }}> · رصيد افتتاح {asMoney(props.shift.opening_cash)} · مستودع {warehouseId.slice(0, 8)}</span>
          </div>
          <span style={{ fontSize: 12, color: "#666" }}>المزامنة: {online ? "متصل" : "أوفلاين"}</span>
        </section>
      )}

      {message && props.shift ? <p style={msg(message.ok)}>{message.text}</p> : null}

      {tab === "sale" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", gap: 16 }}>
          <section style={box}>
            <h2 style={{ marginTop: 0, fontSize: 17 }}>الأصناف</h2>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم / باركود / SKU" style={{ ...input, marginBottom: 10 }} />
            <div style={{ maxHeight: 420, overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>الصنف</th><th style={th}>الباركود</th><th style={th}>السعر</th><th style={th} /></tr></thead>
                <tbody>
                  {filtered.map((v) => (
                    <tr key={v.variant_id}>
                      <td style={td}>{v.product_name}{v.variant_name ? ` - ${v.variant_name}` : ""}</td>
                      <td style={td}>{v.barcode || v.sku || "-"}</td>
                      <td style={td}>{v.price == null ? "-" : asMoney(v.price)}</td>
                      <td style={td}><button type="button" onClick={() => addToCart(v)} style={ghost}>+</button></td>
                    </tr>
                  ))}
                  {!filtered.length ? <tr><td style={td} colSpan={4}>لا توجد نتائج.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </section>

          <section style={box}>
            <h2 style={{ marginTop: 0, fontSize: 17 }}>السلة والدفع</h2>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>الصنف</th><th style={th}>الكمية</th><th style={th}>السعر</th><th style={th}>الخصم</th><th style={th}>الضريبة</th><th style={th} /></tr></thead>
                <tbody>
                  {cart.map((l, i) => (
                    <tr key={`${l.variant.variant_id}-${i}`}>
                      <td style={td}>{l.variant.product_name}</td>
                      <td style={td}><input type="number" min="0.000001" step="0.001" value={l.qty} onChange={(e) => patchCart(i, { qty: Number(e.target.value) })} style={{ ...input, width: 70 }} /></td>
                      <td style={td}><input type="number" min="0" step="0.01" value={l.unit_price} onChange={(e) => patchCart(i, { unit_price: Number(e.target.value) })} style={{ ...input, width: 80 }} /></td>
                      <td style={td}><input type="number" min="0" step="0.01" value={l.discount} onChange={(e) => patchCart(i, { discount: Number(e.target.value) })} style={{ ...input, width: 70 }} /></td>
                      <td style={td}><input type="number" min="0" step="0.01" value={l.tax} onChange={(e) => patchCart(i, { tax: Number(e.target.value) })} style={{ ...input, width: 70 }} /></td>
                      <td style={td}><button type="button" onClick={() => setCart((prev) => prev.filter((_, j) => j !== i))} style={ghost}>×</button></td>
                    </tr>
                  ))}
                  {!cart.length ? <tr><td style={td} colSpan={6}>السلة فارغة.</td></tr> : null}
                </tbody>
              </table>
            </div>
            <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
              <strong style={{ fontSize: 14 }}>الدفع المختلط</strong>
              {payments.map((p, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,120px),1fr))", gap: 6 }}>
                  <select value={p.method_id} onChange={(e) => setPayments((prev) => prev.map((x, j) => j === i ? { ...x, method_id: e.target.value, method_name: props.paymentMethods.find((m) => m.id === e.target.value)?.name || x.method_name } : x))} style={input}>
                    {props.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <input type="number" min="0" step="0.01" value={p.amount} onChange={(e) => setPayments((prev) => prev.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))} placeholder="المبلغ" style={input} />
                  <button type="button" onClick={() => setPayments((prev) => prev.map((x, j) => j === i ? { ...x, amount: String(Math.max(0, Math.round(due * 100) / 100)) } : x))} style={ghost}>المتبقي</button>
                  <button type="button" onClick={() => setPayments((prev) => prev.filter((_, j) => j !== i))} style={ghost}>×</button>
                </div>
              ))}
              <button type="button" onClick={addPayment} style={ghost}>+ طريقة دفع</button>
              <label style={{ ...label, display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={allowNegative} onChange={(e) => setAllowNegative(e.target.checked)} /> تجاوز منع النقص (صلاحية إدارة)
              </label>
              <input value={saleNote} onChange={(e) => setSaleNote(e.target.value)} placeholder="ملاحظة الفاتورة" style={input} />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                <span>الإجمالي: {asMoney(subtotal)} {currency}</span>
                <span>المدفوع: {asMoney(paid)}</span>
                <span style={{ color: due > 0 ? "#9a5b00" : "#1f6f43" }}>المتبقي: {asMoney(due)}</span>
              </div>
              <button type="button" onClick={doSaveSale} disabled={busy || !warehouseId} style={primary}>حفظ الفاتورة</button>
              <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                <button type="button" onClick={() => receipt ? window.print() : setMessage({ ok: false, text: "احفظ الفاتورة أولاً لعرض/طباعة الإيصال." })} style={ghost}>طباعة الإيصال</button>
                <button type="button" onClick={openCashDrawer} disabled={drawerBusy} style={ghost}>{drawerBusy ? "جارٍ فتح الدرج..." : "فتح درج النقد"}</button>
              </div>
            </div>
          </section>
        </div>
      ) : null}

      {tab === "return" ? (
        <section style={box}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>مرتجع جزئي</h2>
          <div style={row}>
            <label style={label}>الفاتورة الأصلية
              <select value={returnInvoiceId} onChange={(e) => setReturnInvoiceId(e.target.value)} style={input}>
                {props.invoices.map((inv) => <option key={inv.id} value={inv.id}>{inv.invoice_no || inv.local_invoice_no || inv.id.slice(0, 8)} — {asMoney(inv.total)}</option>)}
              </select>
            </label>
            <label style={label}>سبب المرتجع
              <input value={returnReason} onChange={(e) => setReturnReason(e.target.value)} style={input} />
            </label>
            <label style={label}>طريقة الإرجاع
              <input value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)} style={input} />
            </label>
          </div>
          <ReturnLines invoiceId={returnInvoiceId} values={returnLines} onChange={setReturnLines} />
          <button type="button" onClick={doReturn} disabled={busy} style={{ ...primary, marginTop: 10 }}>حفظ المرتجع</button>
        </section>
      ) : null}

            {tab === "close" ? (
        <section style={box}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>إقفال الوردية (Z Report)</h2>
          {props.shift ? (
            <>
              <div style={row}>
                <label style={label}>الرصيد الفعلي
                  <input type="number" min="0" step="0.01" value={closeCash} onChange={(e) => setCloseCash(e.target.value)} style={input} />
                </label>
                <label style={label}>ملاحظة الإقفال
                  <input value={shiftNote} onChange={(e) => setShiftNote(e.target.value)} style={input} />
                </label>
                <button type="button" onClick={doCloseShift} disabled={busy} style={primary}>إقفال الوردية</button>
              </div>
            </>
          ) : null}
          {zReport ? (
            <div style={{ marginTop: 12, fontSize: 13 }}>
              <strong>تقرير Z</strong>
              <p>عدد الفواتير: {String(zReport.invoice_count ?? 0)}</p>
              <p>إجمالي المبيعات: {asMoney(zReport.sales_total)}</p>
              <p>إجمالي المرتجعات: {asMoney(zReport.returns_total)}</p>
              <div>حسب طريقة الدفع: {(zReport.payments ?? []).map((p: any) => `${p.method}: ${asMoney(p.amount)}`).join(" | ") || "-"}</div>
              <button type="button" onClick={() => window.print()} style={{ ...ghost, marginTop: 8 }}>طباعة</button>
            </div>
          ) : (!props.shift ? <p style={{ color: "#666" }}>لا توجد وردية مفتوحة ولا تقرير Z محفوظ.</p> : null)}
        </section>
      ) : null}{receipt ? <Receipt data={receipt} onClose={() => setReceipt(null)} /> : null}
    </div>
  );
}

function ReturnLines({ invoiceId, values, onChange }: { invoiceId: string; values: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const [lines, setLines] = useState<any[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!invoiceId) { setLines([]); return; }
    void (async () => {
      const res = await fetch(`/api/pos/invoice-lines?invoice_id=${encodeURIComponent(invoiceId)}`);
      if (!res.ok || cancelled) return;
      const json = await res.json();
      if (!cancelled) setLines(json.data || []);
    })();
    return () => { cancelled = true; };
  }, [invoiceId]);
  return (
    <div style={{ marginTop: 12, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th style={th}>الصنف</th><th style={th}>الكمية الأصلية</th><th style={th}>الكمية المرتجعة</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td style={td}>{l.product_name || l.variant_id?.slice(0, 8)}</td>
              <td style={td}>{asMoney(l.qty)}</td>
              <td style={td}><input type="number" min="0" max={Number(l.qty)} step="0.001" value={values[l.id] || "0"} onChange={(e) => onChange({ ...values, [l.id]: e.target.value })} style={{ ...input, width: 90 }} /></td>
            </tr>
          ))}
          {!lines.length ? <tr><td style={td} colSpan={3}>لا توجد سطور (تأكد من تحقق API سطور الفاتورة).</td></tr> : null}
        </tbody>
      </table>
    </div>
  );
}

function Receipt({ data, onClose }: { data: any; onClose: () => void }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.4)", display: "grid", placeItems: "center", zIndex: 50 }}>
      <div style={{ background: "#fff", borderRadius: 12, padding: 20, width: "min(480px, calc(100vw - 24px))", maxHeight: "calc(100vh - 24px)", overflow: "auto" }}>
        <h3 style={{ marginTop: 0 }}>إيصال البيع</h3>
        <p style={{ fontSize: 12, color: "#666" }}>رقم الفاتورة: {data.result?.invoice_no || data.idempotency_key}</p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <tbody>
              {data.lines.map((l: any, i: number) => <tr key={i}><td>{l.variant_id.slice(0, 8)}</td><td>{l.qty}</td><td>{asMoney(l.qty * l.unit_price)}</td></tr>)}
            </tbody>
          </table>
        </div>
        <p><strong>الإجمالي: {asMoney(data.result?.total)} {data.currency_code}</strong></p>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" onClick={() => window.print()} style={primary}>طباعة</button>
          <button type="button" onClick={onClose} style={ghost}>إغلاق</button>
        </div>
      </div>
    </div>
  );
}

