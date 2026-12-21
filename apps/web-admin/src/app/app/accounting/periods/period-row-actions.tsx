"use client";

import { useFormState } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import { closeFiscalPeriodAction, lockFiscalPeriodAction, reopenFiscalPeriodAction, type PeriodActionState } from "./actions";

const initial: PeriodActionState = {};
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const reasonInput: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "6px 8px", fontSize: 12, background: "#fff", minWidth: 140, width: "100%" };
const err: React.CSSProperties = { margin: "4px 0 0", color: "#b42318", fontSize: 11, maxWidth: 260 };
const ok: React.CSSProperties = { margin: "4px 0 0", color: "#166534", fontSize: 11, maxWidth: 260 };

function Feedback({ state }: { state: PeriodActionState }) {
  return (
    <>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
    </>
  );
}

export function ClosePeriodButton({ periodId }: { periodId: string }) {
  const [state, action] = useFormState(closeFiscalPeriodAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="period_id" value={periodId} />
      <input name="reason" required placeholder="سبب الإغلاق" style={reasonInput} />
      <ConfirmSubmitButton message="إغلاق الفترة يمنع الترحيل عليها. هل تريد المتابعة؟" style={mini}>إغلاق</ConfirmSubmitButton>
      <Feedback state={state} />
    </form>
  );
}

export function LockPeriodButton({ periodId }: { periodId: string }) {
  const [state, action] = useFormState(lockFiscalPeriodAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="period_id" value={periodId} />
      <input name="reason" required placeholder="سبب القفل" style={reasonInput} />
      <ConfirmSubmitButton message="القفل نهائي أقوى من الإغلاق؛ لا يمكن الترحيل على الفترة المقفلة. هل تريد المتابعة؟" style={mini}>قفل</ConfirmSubmitButton>
      <Feedback state={state} />
    </form>
  );
}

export function ReopenPeriodButton({ periodId }: { periodId: string }) {
  const [state, action] = useFormState(reopenFiscalPeriodAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="period_id" value={periodId} />
      <input name="reason" required placeholder="سبب إعادة الفتح" style={reasonInput} />
      <ConfirmSubmitButton message="إعادة الفتح تسمح بترحيل قيود جديدة على الفترة. هل تريد المتابعة؟" style={mini}>إعادة فتح</ConfirmSubmitButton>
      <Feedback state={state} />
    </form>
  );
}
