"use client";

import { useFormState, useFormStatus } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import { createPostingRuleAction, processAccountingEventAction, type PostingActionState } from "./actions";

type AccountOpt = { id: string; code: string; name_ar: string };
const initial: PostingActionState = {};
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "9px 10px", fontSize: 14, background: "#fff", width: "100%" };
const primary: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", alignItems: "end" };

function Feedback({ state }: { state: PostingActionState }) {
  return (
    <>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
    </>
  );
}

export function PostingRuleForm({ accounts }: { accounts: AccountOpt[] }) {
  const [state, action] = useFormState(createPostingRuleAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <div style={grid}>
        <label style={label}>نوع الحدث<input name="event_type" required placeholder="pos.invoice.created" style={input} dir="ltr" /></label>
        <label style={label}>حساب المدين
          <select name="debit_account_id" required style={input} defaultValue="">
            <option value="">اختر...</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name_ar}</option>)}
          </select>
        </label>
        <label style={label}>حساب الدائن
          <select name="credit_account_id" required style={input} defaultValue="">
            <option value="">اختر...</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name_ar}</option>)}
          </select>
        </label>
        <label style={label}>المصدر
          <select name="source_type" style={input} defaultValue="pos">
            <option value="pos">نقطة البيع</option>
            <option value="purchase">مشتريات</option>
            <option value="payroll">رواتب</option>
            <option value="inventory">مخزون</option>
          </select>
        </label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>الوصف<input name="description" style={input} /></label>
      </div>
      <Feedback state={state} />
      <PendingButton label="حفظ القاعدة" />
    </form>
  );
}

function PendingButton({ label: textLabel }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={primary}>{pending ? "..." : textLabel}</button>;
}

export function ProcessEventForm({ eventTypes }: { eventTypes: string[] }) {
  const [state, action] = useFormState(processAccountingEventAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <datalist id="accounting-event-types">
        {eventTypes.map((t) => <option key={t} value={t} />)}
      </datalist>
      <div style={grid}>
        <label style={{ ...label, gridColumn: "1 / -1" }}>معرّف الحدث (اختياري)<input name="event_id" placeholder="اتركه فارغًا لتوليد معرّف جديد" style={input} dir="ltr" /></label>
        <label style={label}>نوع الحدث<input name="event_type" required list="accounting-event-types" placeholder="pos.invoice.created" style={input} dir="ltr" /></label>
        <label style={label}>التاريخ<input name="occurred_at" type="date" defaultValue={new Date().toISOString().slice(0, 10)} style={input} dir="ltr" /></label>
        <label style={label}>المبلغ<input name="amount" type="number" min="0.01" step="0.01" required style={input} dir="ltr" /></label>
        <label style={label}>العملة<input name="currency_code" defaultValue="USD" style={input} dir="ltr" /></label>
        <label style={{ ...label, gridColumn: "1 / -1" }}>البيان<input name="description" style={input} /></label>
      </div>
      <Feedback state={state} />
      <ConfirmSubmitButton message="سيتم إنشاء قيد محاسبي مرحّل لهذا الحدث. هل تريد المتابعة؟" style={primary}>معالجة الحدث</ConfirmSubmitButton>
    </form>
  );
}
