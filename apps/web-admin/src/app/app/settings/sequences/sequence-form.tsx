"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createSequenceAction, type SequenceActionState } from "./actions";

const initial: SequenceActionState = {};
function Submit() { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : "حفظ السلسلة"}</button>; }

export function SequenceForm({ branches }: { branches: Array<{ id: string; name: string }> }) {
  const [state, action] = useFormState(createSequenceAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة سلسلة ترقيم</h2>
      <div style={grid2}>
        <label style={label}>نوع المستند
          <select name="doc_type" style={input} defaultValue="sale_invoice">
            <option value="sale_invoice">فاتورة بيع</option>
            <option value="purchase_invoice">فاتورة شراء</option>
            <option value="sales_return">مرتجع بيع</option>
            <option value="purchase_return">مرتجع شراء</option>
            <option value="receipt_voucher">سند قبض</option>
            <option value="payment_voucher">سند دفع</option>
            <option value="journal_entry">قيد يومية</option>
          </select>
        </label>
        <label style={label}>الفرع (اختياري)
          <select name="branch_id" style={input} defaultValue="">
            <option value="">كل الفروع (افتراضي)</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label style={label}>البادئة<input name="prefix" placeholder="INV-" style={input} /></label>
        <label style={label}>طول الرقم<input name="padding" type="number" min={1} max={12} defaultValue={6} style={input} /></label>
        <label style={label}>الرقم التالي<input name="next_number" type="number" min={1} defaultValue={1} style={input} /></label>
        <label style={label}>إعادة الترقيم
          <select name="reset_policy" style={input} defaultValue="never">
            <option value="never">لا</option>
            <option value="yearly">سنوياً</option>
            <option value="monthly">شهرياً</option>
          </select>
        </label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Submit />
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12, marginBottom: 16 };
const h2: React.CSSProperties = { margin: 0, fontSize: 18 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
