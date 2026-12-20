"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createPosTerminalAction, type TerminalActionState } from "./actions";

const initial: TerminalActionState = {};
function Submit() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={btn}>{pending ? "..." : "إضافة طرفية"}</button>;
}

export function PosTerminalForm({ branches, warehouses }: { branches: Array<{ id: string; name: string }>; warehouses: Array<{ id: string; name: string }> }) {
  const [state, action] = useFormState(createPosTerminalAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة طرفية</h2>
      <div style={grid2}>
        <label style={label}>رمز الطرفية<input name="code" placeholder="POS-01" required style={input} /></label>
        <label style={label}>الاسم<input name="name" placeholder="كاشير 1" style={input} /></label>
        <label style={label}>الفرع
          <select name="branch_id" style={input} defaultValue="">
            <option value="">بدون فرع</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label style={label}>المستودع
          <select name="warehouse_id" style={input} defaultValue="">
            <option value="">بدون مستودع</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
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
