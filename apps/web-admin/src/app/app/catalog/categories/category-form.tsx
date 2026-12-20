"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createCategoryAction, type CategoryActionState } from "./actions";

const initial: CategoryActionState = {};
function Submit() {
  const { pending } = useFormStatus();
  return <button disabled={pending} style={btn}>{pending ? "..." : "إضافة التصنيف"}</button>;
}

export function CategoryCreateForm({ categories }: { categories: Array<{ id: string; name_ar: string }> }) {
  const [state, action] = useFormState(createCategoryAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة تصنيف</h2>
      <div style={grid2}>
        <label style={label}>الاسم (عربي)<input name="name_ar" required style={input} /></label>
        <label style={label}>الاسم (إنجليزي)<input name="name_en" style={input} /></label>
        <label style={label}>تصنيف أب (اختياري)
          <select name="parent_id" defaultValue="" style={input}>
            <option value="">— بدون —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}
          </select>
        </label>
        <label style={label}>ترتيب العرض<input name="sort_order" type="number" min={0} defaultValue={0} style={input} /></label>
      </div>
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
