"use client";

import { useFormState } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import { closeFiscalPeriodAction, type PeriodActionState } from "./actions";

const initial: PeriodActionState = {};
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const err: React.CSSProperties = { margin: "4px 0 0", color: "#b42318", fontSize: 11, maxWidth: 260 };
const ok: React.CSSProperties = { margin: "4px 0 0", color: "#166534", fontSize: 11, maxWidth: 260 };

export function ClosePeriodButton({ periodId }: { periodId: string }) {
  const [state, action] = useFormState(closeFiscalPeriodAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 2 }}>
      <input type="hidden" name="period_id" value={periodId} />
      <ConfirmSubmitButton message="إغلاق الفترة نهائي؛ لن يمكن الترحيل عليها بعد الإغلاق. هل تريد المتابعة؟" style={mini}>إغلاق</ConfirmSubmitButton>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
    </form>
  );
}
