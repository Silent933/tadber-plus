"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createScaleRuleAction, type ScaleRuleState } from "./actions";

const initial: ScaleRuleState = {};
const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: 12 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "7px 9px", fontSize: 13, width: "100%" };
function Submit() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={btn}>{pending ? "..." : "حفظ القاعدة"}</button>;
}

export function ScaleRuleForm() {
  const [state, action] = useFormState<ScaleRuleState, FormData>(createScaleRuleAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 8 }}>
      <label style={label}>الاسم (عربي)<input name="name_ar" required style={input} /></label>
      <label style={label}>الاسم (إنجليزي)<input name="name_en" style={input} /></label>
      <label style={label}>النوع
        <select name="barcode_type" style={input}>
          <option value="scale_weight">وزن</option>
          <option value="scale_price">سعر</option>
        </select>
      </label>
      <label style={label}>نمط Regex (مجموعة الوزن/السعر بين قوسين)
        <input name="regex_pattern" required placeholder="^(\d{5})(\d{3})$" style={input} dir="ltr" />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
        <label style={label}>مجموعة الوزن<input name="weight_group" type="number" min="1" style={input} /></label>
        <label style={label}>مجموعة السعر<input name="price_group" type="number" min="1" style={input} /></label>
        <label style={label}>الأولوية<input name="priority" type="number" defaultValue="0" style={input} /></label>
      </div>
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
        <input type="checkbox" name="is_active" defaultChecked /> مفعلة
      </label>
      <Submit />
      {state.error ? <p style={{ color: "#b42318", fontSize: 12 }}>{state.error}</p> : null}
      {state.success ? <p style={{ color: "#1f6f43", fontSize: 12 }}>{state.success}</p> : null}
    </form>
  );
}

const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "9px 13px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 13 };
