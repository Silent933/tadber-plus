"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createTaxAction, type TaxActionState } from "./actions";

const initial: TaxActionState = {};
function Submit() { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : "حفظ الضريبة"}</button>; }

export function TaxCreateForm() {
  const [state, action] = useFormState(createTaxAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة ضريبة</h2>
      <div style={grid2}>
        <label style={label}>الاسم<input name="name" placeholder="VAT" required style={input} /></label>
        <label style={label}>النوع
          <select name="rate_type" style={input} defaultValue="percent">
            <option value="percent">نسبة %</option>
            <option value="fixed">مبلغ ثابت</option>
          </select>
        </label>
        <label style={label}>القيمة<input name="rate_value" type="number" min="0" step="0.0001" defaultValue="0" required style={input} /></label>
        <label style={label}>تنطبق على
          <select name="applies_to" style={input} defaultValue="invoice">
            <option value="invoice">الفاتورة</option>
            <option value="line">سطر الصنف</option>
            <option value="service">خدمة</option>
          </select>
        </label>
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <label style={checkLabel}><input type="checkbox" name="is_inclusive" /> السعر شامل الضريبة</label>
        <label style={checkLabel}><input type="checkbox" name="is_active" /> تفعيل الضريبة</label>
      </div>
      <p style={note}>افتراضيًا تبقى الضرائب غير مفعلة حتى تقوم بتفعيلها.</p>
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
const note: React.CSSProperties = { margin: 0, color: "#666", fontSize: 13 };
