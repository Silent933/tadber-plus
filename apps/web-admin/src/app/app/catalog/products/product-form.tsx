"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createProductAction, type ProductActionState } from "./actions";

const initial: ProductActionState = {};
function Submit() {
  const { pending } = useFormStatus();
  return <button disabled={pending} style={btn}>{pending ? "..." : "إضافة منتج"}</button>;
}

export function ProductCreateForm(props: {
  categories: Array<{ id: string; name_ar: string }>;
  units: Array<{ id: string; name_ar: string; code: string | null }>;
}) {
  const [state, action] = useFormState(createProductAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إضافة منتج / خدمة</h2>
      <div style={grid2}>
        <label style={label}>الاسم (عربي)<input name="name_ar" required style={input} /></label>
        <label style={label}>الاسم (إنجليزي)<input name="name_en" style={input} /></label>
        <label style={label}>النوع
          <select name="type" defaultValue="product" style={input}>
            <option value="product">منتج</option>
            <option value="service">خدمة</option>
            <option value="bundle">حزمة/تجميعة</option>
          </select>
        </label>
        <label style={label}>التصنيف
          <select name="category_id" defaultValue="" style={input}>
            <option value="">— بدون —</option>
            {props.categories.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}
          </select>
        </label>
        <label style={label}>الوحدة الأساسية
          <select name="base_unit_id" defaultValue="" style={input}>
            <option value="">— لاحقًا —</option>
            {props.units.map((u) => <option key={u.id} value={u.id}>{u.name_ar}{u.code ? ` (${u.code})` : ""}</option>)}
          </select>
        </label>
        <label style={label}>طريقة التكلفة
          <select name="default_cost_method" defaultValue="average" style={input}>
            <option value="average">متوسط (Average)</option>
            <option value="last">آخر تكلفة (Last)</option>
          </select>
        </label>
      </div>
      <div style={checks}>
        <label style={check}><input type="checkbox" name="track_stock" defaultChecked /> تتبع المخزون</label>
        <label style={check}><input type="checkbox" name="track_batches" /> تتبع الدُفعات</label>
        <label style={check}><input type="checkbox" name="is_expirable" /> له صلاحية</label>
        <label style={check}><input type="checkbox" name="has_variants" /> له متغيرات (Variants)</label>
      </div>
      <p style={note}>في حال تفعيل المتغيرات، سيتم إنشاء متغير افتراضي تلقائيًا ويمكنك إضافة متغيرات/باركودات وأسعار أخرى لاحقًا.</p>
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
const checks: React.CSSProperties = { display: "flex", gap: 16, flexWrap: "wrap" };
const check: React.CSSProperties = { display: "flex", gap: 8, alignItems: "center", fontSize: 14 };
const note: React.CSSProperties = { margin: 0, color: "#666", fontSize: 12 };
