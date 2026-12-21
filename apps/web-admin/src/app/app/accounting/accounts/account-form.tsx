"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createAccountAction, type AccountActionState } from "./actions";

const initial: AccountActionState = {};
function Submit() {
  const { pending } = useFormStatus();
  return <button disabled={pending} style={btn}>{pending ? "..." : "حفظ الحساب"}</button>;
}

export function AccountCreateForm() {
  const [state, action] = useFormState(createAccountAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة حساب</h2>
      <div style={grid2}>
        <label style={label}>الرمز<input name="code" required style={input} placeholder="1000" /></label>
        <label style={label}>الاسم (عربي)<input name="name_ar" required style={input} /></label>
        <label style={label}>الاسم (EN)<input name="name_en" style={input} /></label>
        <label style={label}>النوع
          <select name="type" style={input} defaultValue="asset">
            <option value="asset">أصل</option>
            <option value="liability">التزام</option>
            <option value="equity">حقوق ملكية</option>
            <option value="revenue">إيراد</option>
            <option value="expense">مصروف</option>
          </select>
        </label>
        <label style={label}>الطبيعة
          <select name="normal_balance" style={input} defaultValue="debit">
            <option value="debit">مدين</option>
            <option value="credit">دائن</option>
          </select>
        </label>
        <label style={label}>ملاحظة<input name="notes" style={input} /></label>
      </div>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
      <Submit />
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
