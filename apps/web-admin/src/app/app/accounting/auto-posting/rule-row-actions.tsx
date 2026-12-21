"use client";

import { useFormState } from "react-dom";
import { togglePostingRuleAction, type PostingActionState } from "./actions";

const initial: PostingActionState = {};
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const err: React.CSSProperties = { margin: "4px 0 0", color: "#b42318", fontSize: 11, maxWidth: 220 };
const ok: React.CSSProperties = { margin: "4px 0 0", color: "#166534", fontSize: 11, maxWidth: 220 };

export function TogglePostingRuleButton({ ruleId, isActive }: { ruleId: string; isActive: boolean }) {
  const [state, action] = useFormState(togglePostingRuleAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 2 }}>
      <input type="hidden" name="rule_id" value={ruleId} />
      <input type="hidden" name="is_active" value={isActive ? "false" : "true"} />
      <button type="submit" style={mini}>{isActive ? "تعطيل" : "تفعيل"}</button>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
    </form>
  );
}
