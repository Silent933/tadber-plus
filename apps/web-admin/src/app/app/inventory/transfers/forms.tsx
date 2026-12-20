"use client";
import { useMemo, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import type { ActionState } from "./actions";
import { createTransferAction, submitTransferAction, completeTransferAction, cancelTransferAction } from "./actions";

const initial: ActionState = {};
type WarehouseOption = { id: string; label: string };
type VariantOption = { id: string; label: string; sku?: string | null; barcode?: string | null };
type LineDraft = { variant_id: string; qty: string; note: string };

function Btn({ label }: { label: string }) { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : label}</button>; }

export function CreateTransferForm(props: { warehouses: WarehouseOption[]; variants: VariantOption[] }) {
  const [state, action] = useFormState(createTransferAction, initial);
  const [lines, setLines] = useState<LineDraft[]>([{ variant_id: props.variants[0]?.id ?? "", qty: "1", note: "" }]);
  const canAdd = props.variants.length > 0;
  const linesJson = useMemo(() => JSON.stringify(lines.map((l) => ({ variant_id: l.variant_id, qty: Number(l.qty), note: l.note || null }))), [lines]);

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }
  function addLine() {
    setLines((prev) => [...prev, { variant_id: props.variants[0]?.id ?? "", qty: "1", note: "" }]);
  }
  function removeLine(index: number) {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  return (
    <form action={action} style={card}>
      <h3 style={h3}>إنشاء تحويل مخزني (مسودة)</h3>
      <div style={grid2}>
        <label style={label}>من مستودع
          <select name="from_warehouse_id" style={input} required defaultValue={props.warehouses[0]?.id ?? ""}>
            {props.warehouses.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </label>
        <label style={label}>إلى مستودع
          <select name="to_warehouse_id" style={input} required defaultValue={props.warehouses[1]?.id ?? props.warehouses[0]?.id ?? ""}>
            {props.warehouses.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </label>
        <label style={label}>رقم مرجعي
          <input name="reference_no" style={input} />
        </label>
        <label style={label}>ملاحظات
          <input name="notes" style={input} />
        </label>
      </div>

      <input type="hidden" name="lines_json" value={linesJson} />
      <div style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14 }}>سطور التحويل ({lines.length})</strong>
          <button type="button" style={smallBtn} onClick={addLine} disabled={!canAdd}>+ إضافة سطر</button>
        </div>
        {lines.map((line, index) => (
          <div key={index} style={{ display: "grid", gap: 8, gridTemplateColumns: "minmax(220px,2fr) minmax(120px,1fr) minmax(160px,1fr) auto", alignItems: "end", border: "1px solid #eee", borderRadius: 8, padding: 10 }}>
            <label style={label}>الصنف/المتغير
              <select value={line.variant_id} onChange={(e) => updateLine(index, { variant_id: e.target.value })} style={input} required>
                <option value="">اختر...</option>
                {props.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </label>
            <label style={label}>الكمية
              <input type="number" min="0.000001" step="0.000001" value={line.qty} onChange={(e) => updateLine(index, { qty: e.target.value })} style={input} required />
            </label>
            <label style={label}>ملاحظة السطر
              <input value={line.note} onChange={(e) => updateLine(index, { note: e.target.value })} style={input} />
            </label>
            <button type="button" style={smallDangerBtn} onClick={() => removeLine(index)} disabled={lines.length <= 1}>حذف</button>
          </div>
        ))}
      </div>

      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}{state.details ? ` (${state.details})` : ""}</p> : null}
      <Btn label="إنشاء التحويل" />
      <p style={hint}>يدعم تحويلًا متعدد السطور. يتم إنشاء المسودة ثم الإرسال ثم الإتمام (الحركات تُنشأ عند الإتمام عبر RPC). تحقق من الصنف والكمية لكل سطر قبل الحفظ.</p>
    </form>
  );
}

export function SubmitTransferButton({ transferId, compact }: { transferId: string; compact?: boolean }) {
  const [state, action] = useFormState(submitTransferAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="transfer_id" value={transferId} />
      <ConfirmSubmitButton message="إرسال التحويل إلى حالة قيد النقل؟" style={compact ? smallBtn : btn}>إرسال (قيد النقل)</ConfirmSubmitButton>
      {state.error ? <span style={err}>{state.error}</span> : null}
      {state.success ? <span style={ok}>{state.success}</span> : null}
    </form>
  );
}

export function CompleteTransferButton({ transferId, idempotencyKey, compact }: { transferId: string; idempotencyKey: string; compact?: boolean }) {
  const [state, action] = useFormState(completeTransferAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="transfer_id" value={transferId} />
      <input type="hidden" name="idempotency_key" value={idempotencyKey} />
      <ConfirmSubmitButton message="إتمام التحويل سيُنشئ حركات مخزون. هل تريد المتابعة؟" style={compact ? smallBtn : btn}>إتمام التحويل</ConfirmSubmitButton>
      {state.error ? <span style={err}>{state.error}</span> : null}
      {state.success ? <span style={ok}>{state.success}</span> : null}
    </form>
  );
}

export function CancelTransferButton({ transferId, compact }: { transferId: string; compact?: boolean }) {
  const [state, action] = useFormState(cancelTransferAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 4 }}>
      <input type="hidden" name="transfer_id" value={transferId} />
      <ConfirmSubmitButton message="هل أنت متأكد من إلغاء التحويل؟" style={compact ? smallDangerBtn : dangerBtn}>إلغاء</ConfirmSubmitButton>
      {state.error ? <span style={err}>{state.error}</span> : null}
      {state.success ? <span style={ok}>{state.success}</span> : null}
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const h3: React.CSSProperties = { margin: 0, fontSize: 16 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const dangerBtn: React.CSSProperties = { border: "1px solid #c88", borderRadius: 8, padding: "10px 14px", background: "#fff5f5", color: "#a11", cursor: "pointer", fontSize: 14, width: "fit-content" };
const smallBtn: React.CSSProperties = { border: "1px solid #1f6f43", borderRadius: 8, padding: "6px 10px", background: "#f3fbf6", color: "#1f6f43", cursor: "pointer", fontSize: 12, width: "fit-content" };
const smallDangerBtn: React.CSSProperties = { border: "1px solid #c88", borderRadius: 8, padding: "6px 10px", background: "#fff5f5", color: "#a11", cursor: "pointer", fontSize: 12, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 12 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 12 };
const hint: React.CSSProperties = { margin: 0, color: "#666", fontSize: 12 };
