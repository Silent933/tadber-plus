"use client";

import { useFormState, useFormStatus } from "react-dom";
import { closeFiscalPeriodAction, type PeriodActionState } from "./actions";

const initial: PeriodActionState = {};
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const err: React.CSSProperties = { margin: "4px 0 0", color: "#b42318", fontSize: 11, maxWidth: 260 };
const ok: React.CSSProperties = { margin: "4px 0 0", color: "#166534", fontSize: 11, maxWidth: 260 };

function Submit() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={mini}>{pending ? "..." : "إغلاق"}</button>;
}

export function ClosePeriodButton({ periodId }: { periodId: string }) {
  const [state, action] = useFormState(closeFiscalPeriodAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 2 }}>
      <input type="hidden" name="period_id" value={periodId} />
      <Submit />
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
    </form>
  );
}
