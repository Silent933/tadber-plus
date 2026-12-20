"use client";
import { useFormState, useFormStatus } from "react-dom";
import type { ActionState } from "./actions";
import { createInventoryCountAction, addCountLineAction, submitCountAction, approveCountAction, cancelCountAction, fillExpectedQtyAction } from "./actions";

const initial: ActionState = {};
function Btn({ label }: { label: string }) { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? '...' : label}</button>; }

export function CreateCountForm({ warehouses }: { warehouses: Array<{id:string;label:string}> }) {
  const [state, action] = useFormState(createInventoryCountAction, initial);
  return (
    <form action={action} style={card}>
      <h3 style={h3}>إنشاء جلسة جرد</h3>
      <div style={grid2}>
        <label style={label}>المستودع<select name="warehouse_id" style={input} required defaultValue={warehouses[0]?.id ?? ''}>{warehouses.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}</select></label>
        <label style={label}>ملاحظات<input name="notes" style={input} /></label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}{state.details ? ` (${state.details})` : ''}</p> : null}
      <Btn label="إنشاء الجرد" />
    </form>
  );
}

export function AddCountLineForm({ countId, variants }: { countId: string; variants: Array<{id:string;label:string}> }) {
  const [state, action] = useFormState(addCountLineAction, initial);
  return (
    <form action={action} style={{ display:'grid', gap:8, marginTop:8 }}>
      <input type="hidden" name="count_id" value={countId} />
      <div style={grid2}>
        <label style={label}>الصنف<select name="variant_id" style={input} required defaultValue={variants[0]?.id ?? ''}>{variants.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
        <label style={label}>الكمية المتوقعة<input name="expected_qty" type="number" step="0.000001" defaultValue="0" style={input} /></label>
        <label style={label}>الكمية المعدودة<input name="counted_qty" type="number" step="0.000001" required style={input} /></label>
        <label style={label}>ملاحظة<input name="note" style={input} /></label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <button style={smallBtn}>حفظ/تحديث سطر</button>
    </form>
  );
}

export function FillExpectedButton({ countId }: { countId: string }) {
  const [state, action] = useFormState(fillExpectedQtyAction, initial);
  return <form action={action} style={{display:'grid',gap:4}}><input type="hidden" name="count_id" value={countId} /><button style={smallBtn}>تعبئة الكميات المتوقعة من الرصيد</button>{state.error?<span style={err}>{state.error}</span>:null}{state.success?<span style={ok}>{state.success}</span>:null}</form>;
}

export function PrintCountButton({ countId }: { countId: string }) {
  return <a href={`/app/inventory/counts/${countId}/print`} target="_blank" rel="noreferrer" style={{ ...smallBtn, textDecoration: 'none', display: 'inline-block' }}>تقرير الفروقات / طباعة</a>;
}

export function SubmitCountButton({ countId }: { countId: string }) {
  const [state, action] = useFormState(submitCountAction, initial);
  return <form action={action} style={{display:'grid',gap:4}}><input type="hidden" name="count_id" value={countId} /><button style={smallBtn}>تسليم للمراجعة</button>{state.error?<span style={err}>{state.error}</span>:null}{state.success?<span style={ok}>{state.success}</span>:null}</form>;
}
export function ApproveCountButton({ countId, idempotencyKey }: { countId: string; idempotencyKey: string }) {
  const [state, action] = useFormState(approveCountAction, initial);
  return <form action={action} style={{display:'grid',gap:4}}><input type="hidden" name="count_id" value={countId} /><input type="hidden" name="idempotency_key" value={idempotencyKey} /><button style={smallBtn}>اعتماد الجرد وإنشاء فروقات</button>{state.error?<span style={err}>{state.error}</span>:null}{state.success?<span style={ok}>{state.success}</span>:null}</form>;
}
export function CancelCountButton({ countId }: { countId: string }) {
  const [state, action] = useFormState(cancelCountAction, initial);
  return <form action={action} style={{display:'grid',gap:4}}><input type="hidden" name="count_id" value={countId} /><button style={smallDangerBtn}>إلغاء</button>{state.error?<span style={err}>{state.error}</span>:null}{state.success?<span style={ok}>{state.success}</span>:null}</form>;
}

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e5e5e0', borderRadius: 12, padding: 16, display: 'grid', gap: 12 };
const h3: React.CSSProperties = { margin: 0, fontSize: 16 };
const grid2: React.CSSProperties = { display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))' };
const label: React.CSSProperties = { display: 'grid', gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: '1px solid #ccc', borderRadius: 8, padding: '10px 12px', fontSize: 14, background: '#fff' };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: '10px 14px', background: '#1f6f43', color: '#fff', cursor: 'pointer', fontSize: 14, width: 'fit-content' };
const smallBtn: React.CSSProperties = { border: '1px solid #1f6f43', borderRadius: 8, padding: '6px 10px', background: '#f3fbf6', color: '#1f6f43', cursor: 'pointer', fontSize: 12, width: 'fit-content' };
const smallDangerBtn: React.CSSProperties = { border: '1px solid #c88', borderRadius: 8, padding: '6px 10px', background: '#fff5f5', color: '#a11', cursor: 'pointer', fontSize: 12, width: 'fit-content' };
const err: React.CSSProperties = { margin: 0, color: '#b42318', fontSize: 12 };
const ok: React.CSSProperties = { margin: 0, color: '#166534', fontSize: 12 };
