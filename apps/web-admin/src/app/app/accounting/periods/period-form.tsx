"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createFiscalPeriodAction, type PeriodActionState } from "./actions";

const initial: PeriodActionState = {};
function Submit() { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : "إنشاء فترة"}</button>; }

export function PeriodCreateForm() {
  const [state, action] = useFormState(createFiscalPeriodAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إنشاء فترة مالية</h2>
      <div style={grid2}>
        <label style={label}>الاسم<input name="name" required style={input} placeholder="2026-12" /></label>
        <label style={label}>من<input name="start_date" type="date" required style={input} /></label>
        <label style={label}>إلى<input name="end_date" type="date" required style={input} /></label>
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
