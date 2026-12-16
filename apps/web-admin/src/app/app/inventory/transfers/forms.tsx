"use client";
import { useFormState, useFormStatus } from "react-dom";
import type { ActionState } from "./actions";
import { createTransferAction, submitTransferAction, completeTransferAction, cancelTransferAction } from "./actions";

const initial: ActionState = {};
function Btn({ label }: { label: string }) { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : label}</button>; }

export function CreateTransferForm(props: { warehouses: Array<{ id: string; label: string }>; variants: Array<{ id: string; label: string }> }) {
  const [state, action] = useFormState(createTransferAction, initial);
  return (
    <form action={action} style={card}>
      <h3 style={h3}>إنشاء تحويل (مسودة)</h3>
      <div style={grid2}>
        <label style={label}>من مستودع
          <select name="from_warehouse_id" style={input} required defaultValue={props.warehouses[0]?.id ?? ""}>
            {props.warehouses.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </label>
        <label style={label}>إلى مستودع
          <select name="to_warehouse_id" style={input} required defaultValue={props.warehouses[1]?.id ?? props.warehouses[0]?.id ?? ""}>
            {props.warehouses.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </label>
        <label style={label}>الصنف/المتغير
          <select name="variant_id" style={input} required defaultValue={props.variants[0]?.id ?? ""}>
            {props.variants.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </label>
        <label style={label}>الكمية (بالوحدة الأساسية)
          <input name="qty" type="number" min="0.000001" step="0.000001" required style={input} />
        </label>
        <label style={label}>رقم مرجعي
          <input name="reference_no" style={input} />
        </label>
        <label style={label}>ملاحظات
          <input name="notes" style={input} />
        </label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}{state.details ? ` (${state.details})` : ""}</p> : null}
      <Btn label="إنشاء التحويل" />
      <p style={hint}>MVP: سطر واحد لكل تحويل (يمكن تطويره لاحقًا إلى عدة أسطر). الإنشاء غير ذري حاليًا (header+line).</p>
    </form>
  );
}

export function SubmitTransferButton({ transferId }: { transferId: string }) {
  const [state, action] = useFormState(submitTransferAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="transfer_id" value={transferId} />
      <button style={smallBtn}>تسليم (قيد النقل)</button>
      {state.error ? <span style={err}>{state.error}</span> : null}
      {state.success ? <span style={ok}>{state.success}</span> : null}
    </form>
  );
}

export function CompleteTransferButton({ transferId, idempotencyKey }: { transferId: string; idempotencyKey: string }) {
  const [state, action] = useFormState(completeTransferAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="transfer_id" value={transferId} />
      <input type="hidden" name="idempotency_key" value={idempotencyKey} />
      <button style={smallBtn}>إكمال التحويل</button>
      {state.error ? <span style={err}>{state.error}</span> : null}
      {state.success ? <span style={ok}>{state.success}</span> : null}
    </form>
  );
}

export function CancelTransferButton({ transferId }: { transferId: string }) {
  const [state, action] = useFormState(cancelTransferAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="transfer_id" value={transferId} />
      <button style={smallDangerBtn}>إلغاء</button>
      {state.error ? <span style={err}>{state.error}</span> : null}
      {state.success ? <span style={ok}>{state.success}</span> : null}
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const h3: React.CSSProperties = { margin: 0, fontSize: 16 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const smallBtn: React.CSSProperties = { border: "1px solid #1f6f43", borderRadius: 8, padding: "6px 10px", background: "#f3fbf6", color: "#1f6f43", cursor: "pointer", fontSize: 12, width: "fit-content" };
const smallDangerBtn: React.CSSProperties = { border: "1px solid #c88", borderRadius: 8, padding: "6px 10px", background: "#fff5f5", color: "#a11", cursor: "pointer", fontSize: 12, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 12 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 12 };
const hint: React.CSSProperties = { margin: 0, color: "#666", fontSize: 12 };
