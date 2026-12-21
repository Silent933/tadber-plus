"use client";

import { useFormState } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import { postJournalAction, reverseJournalAction, type JournalActionState } from "./actions";

const initial: JournalActionState = {};
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };
const err: React.CSSProperties = { margin: "4px 0 0", color: "#b42318", fontSize: 11, maxWidth: 260 };
const ok: React.CSSProperties = { margin: "4px 0 0", color: "#166534", fontSize: 11, maxWidth: 260 };
const wrap: React.CSSProperties = { display: "grid", gap: 2 };

export function PostJournalButton({ journalId }: { journalId: string }) {
  const [state, action] = useFormState(postJournalAction, initial);
  return (
    <form action={action} style={wrap}>
      <input type="hidden" name="journal_entry_id" value={journalId} />
      <ConfirmSubmitButton message="ترحيل القيد نهائي؛ لن يمكن تعديله مباشرة. هل تريد المتابعة؟" style={mini}>ترحيل</ConfirmSubmitButton>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
    </form>
  );
}

export function ReverseJournalButton({ journalId }: { journalId: string }) {
  const [state, action] = useFormState(reverseJournalAction, initial);
  return (
    <form action={action} style={wrap}>
      <input type="hidden" name="journal_entry_id" value={journalId} />
      <input name="reason" required placeholder="سبب العكس (مطلوب)" style={{ border: "1px solid #ccc", borderRadius: 8, padding: "6px 8px", fontSize: 12, background: "#fff", minWidth: 140 }} dir="rtl" />
      <ConfirmSubmitButton message="سيتم إنشاء قيد عكسي مرحّل. هل تريد المتابعة؟" style={mini}>إنشاء قيد عكس</ConfirmSubmitButton>
      {state.error ? <p role="alert" style={err}>{state.error}</p> : null}
      {state.success ? <p role="status" style={ok}>{state.success}</p> : null}
    </form>
  );
}
