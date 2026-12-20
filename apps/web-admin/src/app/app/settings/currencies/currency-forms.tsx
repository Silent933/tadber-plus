"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createCurrencyAction, createExchangeRateAction, type CurrencyActionState } from "./actions";

const initial: CurrencyActionState = {};
function Submit({ label }: { label: string }) { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : label}</button>; }

export function CurrencyCreateForm() {
  const [state, action] = useFormState(createCurrencyAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة عملة</h2>
      <div style={grid2}>
        <label style={label}>الرمز (ISO)<input name="code" placeholder="SYP" maxLength={3} required style={input} /></label>
        <label style={label}>الاسم<input name="name" placeholder="Syrian Pound" required style={input} /></label>
        <label style={label}>الرمز المختصر<input name="symbol" placeholder="ل.س" style={input} /></label>
        <label style={label}>عدد الكسور<input name="decimals" type="number" min={0} max={6} defaultValue={2} style={input} /></label>
      </div>
      <label style={{ ...label, display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" name="is_base" /> تعيين كعملة أساسية</label>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Submit label="حفظ العملة" />
    </form>
  );
}

export function ExchangeRateForm({ currencies, defaultBase }: { currencies: string[]; defaultBase?: string | null }) {
  const [state, action] = useFormState(createExchangeRateAction, initial);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة سعر صرف يدوي</h2>
      <div style={grid2}>
        <label style={label}>من (Base)
          <select name="base_currency_code" defaultValue={defaultBase ?? currencies[0] ?? ""} style={input}>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label style={label}>إلى (Quote)
          <select name="quote_currency_code" defaultValue={currencies.find((c)=>c!==defaultBase) ?? currencies[1] ?? ""} style={input}>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label style={label}>السعر<input name="rate" type="number" min="0" step="0.000001" required style={input} /></label>
        <label style={label}>التاريخ<input name="rate_date" type="date" defaultValue={today} required style={input} /></label>
      </div>
      <label style={label}>ملاحظة المصدر<input name="source_note" placeholder="سعر يدوي" style={input} /></label>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Submit label="حفظ سعر الصرف" />
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const h2: React.CSSProperties = { margin: 0, fontSize: 18 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
