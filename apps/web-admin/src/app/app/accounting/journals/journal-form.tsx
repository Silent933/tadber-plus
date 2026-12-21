"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { createJournalAction, type JournalActionState } from "./actions";

type AccountOpt = { id: string; code: string; name_ar: string };
type Line = { account_id: string; debit: string; credit: string; note: string };
const emptyLine = (): Line => ({ account_id: "", debit: "0", credit: "0", note: "" });
const initial: JournalActionState = {};
const num = (v: string) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Submit({ disabled }: { disabled?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending || disabled} style={{ ...btn, ...(disabled ? { opacity: 0.5, cursor: "not-allowed" } : {}) }}>{pending ? "..." : "حفظ القيد (مسودة)"}</button>;
}

export function JournalCreateForm({ accounts }: { accounts: AccountOpt[] }) {
  const [state, action] = useFormState(createJournalAction, initial);
  const [lines, setLines] = useState<Line[]>(() => [emptyLine(), emptyLine(), emptyLine(), emptyLine()]);
  const setLine = (i: number, key: keyof Line, value: string) => setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, [key]: value } : l)));

  const totalDebit = lines.reduce((s, l) => s + num(l.debit), 0);
  const totalCredit = lines.reduce((s, l) => s + num(l.credit), 0);
  const diff = Math.round((totalDebit - totalCredit) * 100) / 100;
  const hasLines = lines.some((l) => l.account_id && (num(l.debit) > 0 || num(l.credit) > 0));
  const balanced = hasLines && totalDebit > 0 && Math.abs(diff) < 0.005;

  return (
    <form action={action} style={card}>
      <h2 style={h2}>قيد يدوي</h2>
      <div style={grid2}>
        <label style={label}>التاريخ<input name="entry_date" type="date" style={input} defaultValue={new Date().toISOString().slice(0, 10)} /></label>
        <label style={label}>العملة<input name="currency_code" style={input} defaultValue="USD" dir="ltr" /></label>
        <label style={label}>سعر الصرف<input name="exchange_rate" type="number" min="0.000001" step="0.000001" style={input} defaultValue="1" dir="ltr" /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>البيان<input name="description" style={input} placeholder="وصف القيد" /></label>
      </div>

      <div className="journal-lines">
        {lines.map((l, i) => (
          <div className="journal-line-card" key={i}>
            <div className="journal-line-title">السطر {i + 1}</div>
            <div className="journal-line-fields">
              <label className="journal-line-account" style={label}>الحساب
                <select name={`line_${i + 1}_account_id`} value={l.account_id} onChange={(e) => setLine(i, "account_id", e.target.value)} style={input}>
                  <option value="">اختر حساب...</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name_ar}</option>)}
                </select>
              </label>
              <label style={label}>مدين
                <input name={`line_${i + 1}_debit`} type="number" min="0" step="0.01" value={l.debit} onChange={(e) => setLine(i, "debit", e.target.value)} style={input} dir="ltr" />
              </label>
              <label style={label}>دائن
                <input name={`line_${i + 1}_credit`} type="number" min="0" step="0.01" value={l.credit} onChange={(e) => setLine(i, "credit", e.target.value)} style={input} dir="ltr" />
              </label>
              <label style={label}>ملاحظة
                <input name={`line_${i + 1}_note`} value={l.note} onChange={(e) => setLine(i, "note", e.target.value)} style={input} />
              </label>
            </div>
          </div>
        ))}
      </div>

      <div className="journal-summary" style={summary}>
        <span>إجمالي المدين: <bdi dir="ltr">{fmt(totalDebit)}</bdi></span>
        <span>إجمالي الدائن: <bdi dir="ltr">{fmt(totalCredit)}</bdi></span>
        <span style={{ color: balanced ? "#166534" : "#b42318", fontWeight: 600 }}>
          {balanced ? "متوازن — الفرق صفر" : <>غير متوازن — الفرق <bdi dir="ltr">{fmt(diff)}</bdi></>}
        </span>
      </div>

      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
      <Submit disabled={!balanced} />
      <p style={{ margin: 0, fontSize: 12, color: "#777" }}>يُحفظ القيد كمسودة بعد التحقق من التوازن، ثم يمكن ترحيله من القائمة أدناه.</p>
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
const summary: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 14, fontSize: 13, background: "#f7f8f5", borderRadius: 8, padding: "10px 12px" };
