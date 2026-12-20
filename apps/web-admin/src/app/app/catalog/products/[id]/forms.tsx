"use client";
import { useFormState, useFormStatus } from "react-dom";
import type { ActionState } from "./actions";
import { addBarcodeAction, deleteBarcodeAction, upsertProductPriceAction, upsertUnitConversionAction, createVariantAction } from "./actions";

const initial: ActionState = {};
function Btn({ label }: { label: string }) { const { pending } = useFormStatus(); return <button disabled={pending} style={btn}>{pending ? "..." : label}</button>; }

export function CreateVariantForm({ productId }: { productId: string }) {
  const [state, action] = useFormState(createVariantAction, initial);
  return (
    <form action={action} style={card}>
      <h3 style={h3}>إضافة متغير (Variant)</h3>
      <input type="hidden" name="product_id" value={productId} />
      <div style={grid2}>
        <label style={label}>الاسم (عربي)<input name="name_ar" style={input} /></label>
        <label style={label}>الاسم (إنجليزي)<input name="name_en" style={input} /></label>
        <label style={label}>SKU<input name="sku" style={input} /></label>
        <label style={label}>باركود أساسي (اختياري)<input name="barcode_primary" style={input} /></label>
        <label style={label}>طريقة التكلفة
          <select name="cost_method" defaultValue="" style={input}>
            <option value="">(افتراضي المنتج)</option>
            <option value="average">متوسط</option>
            <option value="last">آخر تكلفة</option>
          </select>
        </label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Btn label="إضافة المتغير" />
    </form>
  );
}

export function AddBarcodeForm(props: { productId: string; variants: Array<{ id: string; label: string }>; units: Array<{ id: string; label: string }> }) {
  const [state, action] = useFormState(addBarcodeAction, initial);
  return (
    <form action={action} style={card}>
      <h3 style={h3}>إضافة باركود</h3>
      <input type="hidden" name="product_id" value={props.productId} />
      <div style={grid2}>
        <label style={label}>المتغير<select name="variant_id" style={input}>{props.variants.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
        <label style={label}>الباركود<input name="barcode" required style={input} /></label>
        <label style={label}>نوع الباركود
          <select name="barcode_type" defaultValue="standard" style={input}>
            <option value="standard">عادي</option>
            <option value="scale_weight">ميزان وزن</option>
            <option value="scale_price">ميزان سعر</option>
          </select>
        </label>
        <label style={label}>الوحدة (اختياري)
          <select name="unit_id" defaultValue="" style={input}>
            <option value="">—</option>
            {props.units.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
        </label>
      </div>
      <label style={check}><input type="checkbox" name="is_primary" /> باركود أساسي</label>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Btn label="حفظ الباركود" />
    </form>
  );
}

export function DeleteBarcodeButton({ productId, barcodeId }: { productId: string; barcodeId: string }) {
  const [state, action] = useFormState(deleteBarcodeAction, initial);
  return (
    <form action={action} style={{ display: "inline-grid", gap: 4 }}>
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="barcode_id" value={barcodeId} />
      <button style={dangerBtn}>حذف</button>
      {state.error ? <span style={err}>{state.error}</span> : null}
    </form>
  );
}

export function PriceForm(props: { productId: string; variants: Array<{ id: string; label: string }>; units: Array<{ id: string; label: string }>; priceLists: Array<{ id: string; label: string }>; defaultCurrency: string }) {
  const [state, action] = useFormState(upsertProductPriceAction, initial);
  return (
    <form action={action} style={card}>
      <h3 style={h3}>إضافة/تحديث سعر</h3>
      <input type="hidden" name="product_id" value={props.productId} />
      <div style={grid2}>
        <label style={label}>المتغير<select name="variant_id" style={input}>{props.variants.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
        <label style={label}>الوحدة<select name="unit_id" style={input}>{props.units.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}</select></label>
        <label style={label}>قائمة الأسعار
          <select name="price_list_id" defaultValue="" style={input}>
            <option value="">(الافتراضي / عام)</option>
            {props.priceLists.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label style={label}>السعر الأساسي<input name="base_price" type="number" min="0" step="0.0001" required style={input} /></label>
        <label style={label}>العملة<input name="base_currency_code" defaultValue={props.defaultCurrency} style={input} /></label>
        <label style={label}>أقل سعر (اختياري)<input name="min_price" type="number" min="0" step="0.0001" style={input} /></label>
        <label style={label}>سعر التكلفة (اختياري)<input name="cost_price" type="number" min="0" step="0.0001" style={input} /></label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Btn label="حفظ السعر" />
    </form>
  );
}

export function UnitConversionForm(props: { productId: string; units: Array<{ id: string; label: string }> }) {
  const [state, action] = useFormState(upsertUnitConversionAction, initial);
  return (
    <form action={action} style={card}>
      <h3 style={h3}>إضافة/تحديث تحويل وحدة</h3>
      <input type="hidden" name="product_id" value={props.productId} />
      <div style={grid2}>
        <label style={label}>الوحدة<select name="unit_id" style={input}>{props.units.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}</select></label>
        <label style={label}>المعامل إلى الوحدة الأساسية<input name="to_base_factor" type="number" min="0.00000001" step="0.00000001" required style={input} /></label>
      </div>
      <div style={checks}>
        <label style={check}><input type="checkbox" name="is_base" /> وحدة أساسية</label>
        <label style={check}><input type="checkbox" name="is_sell_unit" defaultChecked /> وحدة بيع</label>
        <label style={check}><input type="checkbox" name="is_purchase_unit" defaultChecked /> وحدة شراء</label>
      </div>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Btn label="حفظ التحويل" />
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const h3: React.CSSProperties = { margin: 0, fontSize: 16 };
const grid2: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const dangerBtn: React.CSSProperties = { border: "1px solid #d8b4b4", borderRadius: 8, padding: "6px 10px", background: "#fff5f5", color: "#a11", cursor: "pointer", fontSize: 12 };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
const checks: React.CSSProperties = { display: "flex", gap: 16, flexWrap: "wrap" };
const check: React.CSSProperties = { display: "flex", gap: 8, alignItems: "center", fontSize: 14 };
