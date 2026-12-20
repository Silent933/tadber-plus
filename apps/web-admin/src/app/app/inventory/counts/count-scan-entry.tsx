"use client";

import { useFormState, useFormStatus } from "react-dom";
import { useRef, useState } from "react";
import { addCountLineAction, type ActionState } from "./actions";

type Option = { id: string; label: string; expected: number };

function SaveButton() {
  const { pending } = useFormStatus();
  return <button type="submit" style={smallBtn} disabled={pending}>{pending ? "..." : "حفظ/تحديث سطر"}</button>;
}

export function CountScanEntry({ countId, options, barcodeMap }: {
  countId: string;
  options: Option[];
  barcodeMap: Record<string, string>;
}) {
  const [state, action] = useFormState<ActionState, FormData>(addCountLineAction, {});
  const [variantId, setVariantId] = useState(options[0]?.id ?? "");
  const [barcode, setBarcode] = useState("");
  const [message, setMessage] = useState("");
  const qtyRef = useRef<HTMLInputElement>(null);
  const selected = options.find((o) => o.id === variantId);

  function onScan(value: string) {
    setBarcode(value);
    const normalized = value.trim();
    if (!normalized) return;
    const found = barcodeMap[normalized] ?? barcodeMap[normalized.replace(/\s/g, "")];
    if (found && options.some((o) => o.id === found)) {
      setVariantId(found);
      setMessage("تم العثور على الصنف — أدخل الكمية المعدودة.");
      requestAnimationFrame(() => qtyRef.current?.focus());
    } else {
      setMessage("الباركود غير معروف — اختر الصنف يدويًا.");
    }
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <label style={label}>مسح الباركود (Enter بعد الإدخال)
        <input value={barcode} onChange={(e) => setBarcode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onScan(barcode); } }} placeholder="امسح أو اكتب الباركود" style={input} dir="ltr" />
      </label>
      {message ? <p style={{ fontSize: 11, color: message.startsWith("تم") ? "#1f6f43" : "#b42318", margin: 0 }}>{message}</p> : null}
      <form action={action} style={{ display: "grid", gap: 8 }}>
        <input type="hidden" name="count_id" value={countId} />
        <input type="hidden" name="variant_id" value={variantId} />
        <input type="hidden" name="expected_qty" value={String(selected?.expected ?? 0)} />
        <div style={grid2}>
          <label style={label}>الصنف
            <select value={variantId} onChange={(e) => setVariantId(e.target.value)} style={input} required>
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <label style={label}>الكمية المتوقعة<input value={String(selected?.expected ?? 0)} readOnly style={{ ...input, background: "#f7f7f5" }} /></label>
          <label style={label}>الكمية المعدودة<input ref={qtyRef} name="counted_qty" type="number" step="0.000001" required style={input} /></label>
          <label style={label}>ملاحظة<input name="note" style={input} /></label>
        </div>
        <SaveButton />
        {state.error ? <p style={err}>{state.error}</p> : null}
        {state.success ? <p style={ok}>{state.success}</p> : null}
      </form>
    </div>
  );
}

const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: 12 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "7px 9px", fontSize: 13, width: "100%" };
const grid2: React.CSSProperties = { display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))" };
const smallBtn: React.CSSProperties = { border: "1px solid #1f6f43", borderRadius: 8, padding: "6px 10px", background: "#f3fbf6", color: "#1f6f43", cursor: "pointer", fontSize: 12, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 12 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 12 };
