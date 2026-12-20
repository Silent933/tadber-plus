"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createPaymentMethodAction, type PaymentMethodActionState } from "./actions";

const initial: PaymentMethodActionState = {};
function Submit() { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : "إضافة طريقة دفع"}</button>; }

export function PaymentMethodForm() {
  const [state, action] = useFormState(createPaymentMethodAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة طريقة دفع</h2>
      <div style={grid2}>
        <label style={label}>الاسم<input name="name" placeholder="شام كاش" required style={input} /></label>
        <label style={label}>النوع
          <select name="type" style={input} defaultValue="cash">
            <option value="cash">نقد</option>
            <option value="bank_transfer">حوالة/تحويل</option>
            <option value="credit">آجل</option>
            <option value="local_wallet">محفظة محلية</option>
            <option value="card">بطاقة</option>
            <option value="other">أخرى</option>
          </select>
        </label>
      </div>
      <label style={checkLabel}><input type="checkbox" name="is_active" defaultChecked /> مفعلة</label>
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
const checkLabel: React.CSSProperties = { display: "flex", gap: 8, alignItems: "center", fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
