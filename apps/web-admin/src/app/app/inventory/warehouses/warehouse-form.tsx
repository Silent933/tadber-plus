"use client";
import { useFormState, useFormStatus } from "react-dom";
import { createWarehouseAction, type WarehouseActionState } from "./actions";

const initial: WarehouseActionState = {};
function Submit() { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : "إضافة مستودع"}</button>; }

export function WarehouseCreateForm() {
  const [state, action] = useFormState(createWarehouseAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة مستودع</h2>
      <div style={grid2}>
        <label style={label}>الاسم (عربي)<input name="name_ar" required style={input} /></label>
        <label style={label}>الاسم (إنجليزي)<input name="name_en" style={input} /></label>
        <label style={label}>الكود<input name="code" placeholder="MAIN" style={input} /></label>
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <label style={check}><input type="checkbox" name="is_default" /> مستودع افتراضي</label>
        <label style={check}><input type="checkbox" name="allow_negative_stock" /> السماح بالسالب (مؤقت/مقيد)</label>
      </div>
      <p style={note}>ملاحظة: سياسة السالب الافتراضية في P2 هي المنع. هذا الخيار على مستوى المستودع ويجب أن يُستخدم بحذر ومع صلاحيات مناسبة لاحقًا.</p>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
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
const check: React.CSSProperties = { display: "flex", gap: 8, alignItems: "center", fontSize: 14 };
const note: React.CSSProperties = { margin: 0, color: "#666", fontSize: 12 };
