"use client";
import { useFormState, useFormStatus } from "react-dom";
import type { ActionState } from "./actions";
import { postDamageExpiryAction } from "./actions";

const initial: ActionState = {};
function Btn() {
  const { pending } = useFormStatus();
  return <button disabled={pending} style={btn}>{pending ? "..." : "تسجيل"}</button>;
}

export function DamageExpiryForm({ warehouses, variants, idempotencyKey }: { warehouses: Array<{ id: string; label: string }>; variants: Array<{ id: string; label: string }>; idempotencyKey: string }) {
  const [state, action] = useFormState(postDamageExpiryAction, initial);
  return (
    <form action={action} style={card}>
      <input type="hidden" name="idempotency_key" value={idempotencyKey} />
      <div style={grid2}>
        <label style={label}>المستودع
          <select name="warehouse_id" style={input} required defaultValue={warehouses[0]?.id ?? ""}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </label>
        <label style={label}>الصنف/المتغير
          <select name="variant_id" style={input} required defaultValue={variants[0]?.id ?? ""}>
            {variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </label>
        <label style={label}>النوع
          <select name="movement_type" style={input} defaultValue="damage">
            <option value="damage">تالف (Damage)</option>
            <option value="expired">منتهي الصلاحية (Expired)</option>
          </select>
        </label>
        <label style={label}>الكمية
          <input name="qty" type="number" min="0.000001" step="0.000001" required style={input} />
        </label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>السبب
          <input name="reason" required style={input} placeholder="مثال: كسر أثناء النقل / منتهي الصلاحية" />
        </label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}{state.details ? ` (${state.details})` : ""}</p> : null}
      <Btn />
      <p style={hint}>يتم خصم الكمية من المخزون عبر RPC مع Idempotency ومنع الرصيد السالب.</p>
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
const hint: React.CSSProperties = { margin: 0, color: "#666", fontSize: 12 };
