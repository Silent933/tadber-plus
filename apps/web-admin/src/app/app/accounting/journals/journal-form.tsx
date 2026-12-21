"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createJournalAction, type JournalActionState } from "./actions";

type AccountOpt = { id: string; code: string; name_ar: string };
const initial: JournalActionState = {};
function Submit() { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : "حفظ القيد (مسودة)"}</button>; }

export function JournalCreateForm({ accounts }: { accounts: AccountOpt[] }) {
  const [state, action] = useFormState(createJournalAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>قيد يدوي</h2>
      <div style={grid2}>
        <label style={label}>التاريخ<input name="entry_date" type="date" style={input} defaultValue={new Date().toISOString().slice(0,10)} /></label>
        <label style={label}>العملة<input name="currency_code" style={input} defaultValue="USD" /></label>
        <label style={label}>سعر الصرف<input name="exchange_rate" type="number" min="0.000001" step="0.000001" style={input} defaultValue="1" /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>البيان<input name="description" style={input} placeholder="وصف القيد" /></label>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={table}>
          <thead><tr><th style={th}>الحساب</th><th style={th}>مدين</th><th style={th}>دائن</th><th style={th}>ملاحظة</th></tr></thead>
          <tbody>
            {[1,2,3,4].map((i) => (
              <tr key={i}>
                <td style={td}>
                  <select name={`line_${i}_account_id`} style={input} defaultValue="">
                    <option value="">اختر حساب...</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name_ar}</option>)}
                  </select>
                </td>
                <td style={td}><input name={`line_${i}_debit`} type="number" min="0" step="0.01" defaultValue="0" style={input} /></td>
                <td style={td}><input name={`line_${i}_credit`} type="number" min="0" step="0.01" defaultValue="0" style={input} /></td>
                <td style={td}><input name={`line_${i}_note`} style={input} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Submit />
      <p style={{ margin: 0, fontSize: 12, color: "#777" }}>MVP: يتم حفظ القيد كمسودة عبر RPC مع تحقق التوازن. الترحيل/العكس من القائمة أدناه.</p>
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const h2: React.CSSProperties = { margin: 0, fontSize: 18 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff", width: "100%" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
