"use client";

import { useFormState, useFormStatus } from "react-dom";
import { postJournalAction, reverseJournalAction, type JournalActionState } from "./actions";

const initial: JournalActionState = {};
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const err: React.CSSProperties = { margin: "4px 0 0", color: "#b42318", fontSize: 11, maxWidth: 260 };
const ok: React.CSSProperties = { margin: "4px 0 0", color: "#166534", fontSize: 11, maxWidth: 260 };
const wrap: React.CSSProperties = { display: "grid", gap: 2 };

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={mini}>{pending ? "..." : label}</button>;
}

export function PostJournalButton({ journalId }: { journalId: string }) {
  const [state, action] = useFormState(postJournalAction, initial);
  return (
    <form action={action} style={wrap}>
      <input type="hidden" name="journal_entry_id" value={journalId} />
      <Submit label="ترحيل" />
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
    </form>
  );
}

export function ReverseJournalButton({ journalId }: { journalId: string }) {
  const [state, action] = useFormState(reverseJournalAction, initial);
  return (
    <form action={action} style={wrap}>
      <input type="hidden" name="journal_entry_id" value={journalId} />
      <input name="reason" placeholder="سبب العكس (اختياري)" style={{ border: "1px solid #ccc", borderRadius: 8, padding: "6px 8px", fontSize: 12, background: "#fff", minWidth: 140 }} />
      <Submit label="عكس" />
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
    </form>
  );
}
