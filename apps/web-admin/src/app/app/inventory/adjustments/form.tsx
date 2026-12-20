"use client";
import { useFormState, useFormStatus } from "react-dom";
import type { ActionState } from "./actions";
import { postAdjustmentAction } from "./actions";

const initial: ActionState = {};
function Btn() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={btn}>{pending ? "جارٍ الحفظ..." : "تسجيل التسوية"}</button>;
}

export function AdjustmentForm(props: {
  warehouses: Array<{ id: string; label: string }>;
  variants: Array<{ id: string; label: string }>;
  defaultCurrency: string;
  idempotencyKey: string;
}) {
  const [state, action] = useFormState(postAdjustmentAction, initial);
  return (
    <form action={action} style={card}>
      <input type="hidden" name="idempotency_key" value={props.idempotencyKey} />
      <div style={grid2}>
        <label style={label}>المستودع
          <select name="warehouse_id" required style={input} defaultValue={props.warehouses[0]?.id ?? ""}>
            {props.warehouses.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </label>
        <label style={label}>الصنف/المتغير
          <select name="variant_id" required style={input} defaultValue={props.variants[0]?.id ?? ""}>
            {props.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </label>
        <label style={label}>نوع التسوية
          <select name="direction" defaultValue="increase" style={input}>
            <option value="increase">زيادة (+)</option>
            <option value="decrease">نقص (-)</option>
          </select>
        </label>
        <label style={label}>الكمية (بالوحدة الأساسية)
          <input name="qty" type="number" min="0.000001" step="0.000001" required style={input} />
        </label>
        <label style={label}>تكلفة الوحدة (اختياري للزيادة)
          <input name="unit_cost" type="number" min="0" step="0.000001" style={input} />
        </label>
        <label style={label}>العملة
          <input name="currency_code" defaultValue={props.defaultCurrency} style={input} />
        </label>
        <label style={label}>تاريخ/وقت الحركة (اختياري)
          <input name="occurred_at" type="datetime-local" style={input} />
        </label>
      </div>
      <label style={label}>سبب التسوية (مطلوب)
        <input name="reason" required style={input} placeholder="مثال: تلف / جرد / تصحيح إدخال..." />
      </label>
      <label style={check}><input type="checkbox" name="allow_negative_override" /> السماح بالسالب (استثناء بصلاحية/قرار واضح)</label>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}{state.details ? <span style={{ color: "#555" }}> ({state.details})</span> : null}</p> : null}
      <Btn />
      <p style={hint}>تُنفذ عبر RPC `inventory_post_adjustment` (بعد تطبيق مسودات SQL على dev). يتم منع السالب افتراضيًا.</p>
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
const hint: React.CSSProperties = { margin: 0, color: "#666", fontSize: 12 };
const check: React.CSSProperties = { display: "flex", gap: 8, alignItems: "center", fontSize: 14 };
