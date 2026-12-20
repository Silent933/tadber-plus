"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import {
  deleteCurrencyAction, deleteExchangeRateAction, toggleCurrencyActiveAction,
  updateCurrencyAction, updateExchangeRateAction, type CurrencyActionState,
} from "./actions";

const initial: CurrencyActionState = {};
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 6, padding: "4px 8px", background: "#fff", cursor: "pointer", fontSize: 11 };
const danger: React.CSSProperties = { ...mini, borderColor: "#c88", color: "#a11" };
const label: React.CSSProperties = { display: "grid", gap: 3, fontSize: 11 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "5px 7px", fontSize: 12, width: "100%" };
const err: React.CSSProperties = { color: "#b42318", fontSize: 11, margin: 0 };
const ok: React.CSSProperties = { color: "#1f6f43", fontSize: 11, margin: 0 };

function Feedback({ state }: { state: CurrencyActionState }) {
  return <>{state.error ? <p style={err}>{state.error}</p> : null}{state.success ? <p style={ok}>{state.success}</p> : null}</>;
}

export function CurrencyRowActions({ currency }: { currency: { id: string; code: string; name: string; symbol: string | null; decimals: number; is_active: boolean; is_base: boolean } }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useFormState<CurrencyActionState, FormData>(updateCurrencyAction, initial);
  return (
    <div style={{ display: "grid", gap: 5, minWidth: 140 }}>
      <button type="button" style={mini} onClick={() => setOpen((v) => !v)}>{open ? "إغلاق" : "تعديل"}</button>
      {open ? (
        <form action={action} style={{ display: "grid", gap: 5 }}>
          <input type="hidden" name="id" value={currency.id} />
          <label style={label}>الاسم<input name="name" defaultValue={currency.name} style={input} required /></label>
          <label style={label}>الرمز المختصر<input name="symbol" defaultValue={currency.symbol ?? ""} style={input} /></label>
          <label style={label}>الكسور<input name="decimals" type="number" min={0} max={6} defaultValue={currency.decimals} style={input} /></label>
          <label style={{ display: "flex", gap: 5, alignItems: "center", fontSize: 11 }}>
            <input type="checkbox" name="is_base" defaultChecked={currency.is_base} /> أساسية
          </label>
          <button type="submit" style={mini}>حفظ</button>
          <Feedback state={state} />
        </form>
      ) : null}
      {!currency.is_base ? (
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
          <form action={toggleCurrencyActiveAction}>
            <input type="hidden" name="id" value={currency.id} />
            <input type="hidden" name="next" value={currency.is_active ? "false" : "true"} />
            <ConfirmSubmitButton message={currency.is_active ? "تعطيل العملة؟" : "تفعيل العملة؟"} style={mini}>{currency.is_active ? "تعطيل" : "تفعيل"}</ConfirmSubmitButton>
          </form>
          <form action={deleteCurrencyAction}>
            <input type="hidden" name="id" value={currency.id} />
            <ConfirmSubmitButton message="حذف العملة نهائيًا؟" style={danger}>حذف</ConfirmSubmitButton>
          </form>
        </div>
      ) : <span style={{ fontSize: 10, color: "#666" }}>العملة الأساسية</span>}
    </div>
  );
}

export function ExchangeRateRowActions({ rate }: { rate: { id: string; rate: number | string; rate_date: string; source_note: string | null } }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useFormState<CurrencyActionState, FormData>(updateExchangeRateAction, initial);
  return (
    <div style={{ display: "grid", gap: 5, minWidth: 140 }}>
      <button type="button" style={mini} onClick={() => setOpen((v) => !v)}>{open ? "إغلاق" : "تعديل"}</button>
      {open ? (
        <form action={action} style={{ display: "grid", gap: 5 }}>
          <input type="hidden" name="id" value={rate.id} />
          <label style={label}>السعر<input name="rate" type="number" step="0.000001" min="0" defaultValue={String(rate.rate)} style={input} required /></label>
          <label style={label}>التاريخ<input name="rate_date" type="date" defaultValue={rate.rate_date} style={input} required /></label>
          <label style={label}>الملاحظة<input name="source_note" defaultValue={rate.source_note ?? ""} style={input} /></label>
          <button type="submit" style={mini}>حفظ</button>
          <Feedback state={state} />
        </form>
      ) : null}
      <form action={deleteExchangeRateAction}>
        <input type="hidden" name="id" value={rate.id} />
        <ConfirmSubmitButton message="حذف سعر الصرف؟" style={danger}>حذف</ConfirmSubmitButton>
      </form>
    </div>
  );
}
