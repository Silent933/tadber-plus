"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createVoucherAction, type VoucherActionState } from "./actions";

type AccountOpt = { id: string; code: string; name_ar: string };
const initial: VoucherActionState = {};
function Submit() { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : "حفظ السند"}</button>; }

export function VoucherCreateForm({ accounts }: { accounts: AccountOpt[] }) {
  const [state, action] = useFormState(createVoucherAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>سند قبض / صرف</h2>
      <div style={grid2}>
        <label style={label}>النوع
          <select name="voucher_type" style={input} defaultValue="receipt">
            <option value="receipt">سند قبض</option>
            <option value="payment">سند صرف</option>
          </select>
        </label>
        <label style={label}>التاريخ<input name="voucher_date" type="date" style={input} defaultValue={new Date().toISOString().slice(0,10)} /></label>
        <label style={label}>حساب النقد/البنك
          <select name="account_id" style={input} required defaultValue="">
            <option value="">اختر...</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name_ar}</option>)}
          </select>
        </label>
        <label style={label}>الحساب المقابل
          <select name="counterparty_account_id" style={input} required defaultValue="">
            <option value="">اختر...</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name_ar}</option>)}
          </select>
        </label>
        <label style={label}>المبلغ<input name="amount" type="number" min="0.01" step="0.01" required style={input} /></label>
        <label style={label}>العملة<input name="currency_code" style={input} defaultValue="USD" /></label>
        <label style={label}>سعر الصرف<input name="exchange_rate" type="number" min="0.000001" step="0.000001" style={input} defaultValue="1" /></label>
        <label style={label}>مرجع<input name="reference_no" style={input} /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>البيان<input name="description" style={input} /></label>
      </div>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
      <Submit />
      <p style={{ margin: 0, fontSize: 12, color: "#777" }}>يتم إنشاء سند مرحّل وقيد متوازن تلقائيًا.</p>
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
