"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import { toggleSettingAction, deleteSettingAction, updateSettingAction, type SharedActionState } from "@/app/app/settings/shared-actions";

const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 6, padding: "3px 7px", background: "#fff", cursor: "pointer", fontSize: 11 };
const danger: React.CSSProperties = { ...mini, borderColor: "#c88", color: "#a11" };
const label: React.CSSProperties = { display: "grid", gap: 3, fontSize: 11 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "5px 7px", fontSize: 12, width: "100%" };
const err: React.CSSProperties = { color: "#b42318", fontSize: 11, margin: 0 };
const ok: React.CSSProperties = { color: "#1f6f43", fontSize: 11, margin: 0 };

export function ToggleActive({ table, id, active, activeLabel = "تفعيل", inactiveLabel = "تعطيل" }: { table: string; id: string; active: boolean; activeLabel?: string; inactiveLabel?: string }) {
  return (
    <form action={toggleSettingAction}>
      <input type="hidden" name="table" value={table} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="next" value={active ? "false" : "true"} />
      <ConfirmSubmitButton message={active ? "هل تريد تعطيل هذا السجل؟" : "هل تريد تفعيل هذا السجل؟"} style={mini}>{active ? inactiveLabel : activeLabel}</ConfirmSubmitButton>
    </form>
  );
}

export function DeleteRow({ table, id }: { table: string; id: string }) {
  return (
    <form action={deleteSettingAction}>
      <input type="hidden" name="table" value={table} />
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmitButton message="هل تريد حذف هذا السجل نهائيًا؟" style={danger}>حذف</ConfirmSubmitButton>
    </form>
  );
}

export type EditField = { name: string; label: string; type?: "text" | "number" | "checkbox" | "json" };

export function EditRow({ table, id, values, fields }: { table: string; id: string; values: Record<string, any>; fields: EditField[] }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, any>>(() => {
    const out: Record<string, any> = {};
    for (const f of fields) out[f.name] = values[f.name] ?? "";
    return out;
  });
  const [state, action] = useFormState<SharedActionState, FormData>(updateSettingAction, {});
  const json = JSON.stringify(draft, (_k, v) => (typeof v === "bigint" ? String(v) : v));

  return (
    <div style={{ display: "grid", gap: 4 }}>
      <button type="button" style={mini} onClick={() => setOpen((v) => !v)}>{open ? "إغلاق" : "تعديل"}</button>
      {open ? (
        <form action={action} style={{ display: "grid", gap: 6, minWidth: 180 }}>
          <input type="hidden" name="table" value={table} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="values_json" value={json} />
          {fields.map((f) => (
            f.type === "checkbox" ? (
              <label key={f.name} style={{ ...label, display: "flex", gap: 5, alignItems: "center" }}>
                <input type="checkbox" checked={Boolean(draft[f.name])} onChange={(e) => setDraft((d) => ({ ...d, [f.name]: e.target.checked }))} /> {f.label}
              </label>
            ) : (
              <label key={f.name} style={label}>{f.label}
                <input
                  style={input}
                  type={f.type === "number" ? "number" : "text"}
                  value={typeof draft[f.name] === "object" ? JSON.stringify(draft[f.name]) : String(draft[f.name] ?? "")}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.name]: e.target.value }))}
                />
              </label>
            )
          ))}
          <button type="submit" style={mini}>حفظ</button>
          {state.error ? <p style={err}>{state.error}</p> : null}
          {state.success ? <p style={ok}>{state.success}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

export function RowActions({ table, id, row, fields, activeField = "is_active", activeLabel, inactiveLabel }: {
  table: string; id: string; row: Record<string, any>; fields: EditField[]; activeField?: string; activeLabel?: string; inactiveLabel?: string;
}) {
  const active = activeField === "status" ? row.status === "active" : Boolean(row.is_active);
  return (
    <div style={{ display: "flex", gap: 5, alignItems: "flex-start", flexWrap: "wrap" }}>
      <EditRow table={table} id={id} values={row} fields={fields} />
      {activeField === "is_active" || activeField === "status" ? <ToggleActive table={table} id={id} active={active} activeLabel={activeLabel} inactiveLabel={inactiveLabel} /> : null}
      <DeleteRow table={table} id={id} />
    </div>
  );
}
