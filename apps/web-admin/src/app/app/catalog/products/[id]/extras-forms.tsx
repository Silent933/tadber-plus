"use client";

import { useFormState, useFormStatus } from "react-dom";
import { ConfirmSubmitButton } from "@/components/ui-client";
import {
  addBundleItemAction, addProductTaxAction, deleteBundleItemAction, deleteProductImageAction,
  deleteProductAction, removeProductTaxAction, setVariantActiveAction, updateProductAction,
  uploadProductImageAction, type ExtraState,
} from "./extras-actions";

const initial: ExtraState = {};
const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: 12 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "6px 8px", fontSize: 13, width: "100%" };
const mini: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 6, padding: "4px 8px", background: "#fff", cursor: "pointer", fontSize: 11 };
const danger: React.CSSProperties = { ...mini, borderColor: "#c88", color: "#a11" };
const ok: React.CSSProperties = { color: "#1f6f43", fontSize: 11 };
const err: React.CSSProperties = { color: "#b42318", fontSize: 11 };
function Status({ state }: { state: ExtraState }) {
  return <>{state.error ? <p style={err}>{state.error}</p> : null}{state.success ? <p style={ok}>{state.success}</p> : null}</>;
}
function Submit({ label: text }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={mini}>{pending ? "..." : text}</button>;
}

export function ProductEditForm({ product }: { product: { id: string; name_ar: string; name_en: string | null; is_active: boolean } }) {
  const [state, action] = useFormState<ExtraState, FormData>(updateProductAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 6 }}>
      <input type="hidden" name="product_id" value={product.id} />
      <label style={label}>الاسم (عربي)<input name="name_ar" defaultValue={product.name_ar} style={input} required /></label>
      <label style={label}>الاسم (إنجليزي)<input name="name_en" defaultValue={product.name_en ?? ""} style={input} /></label>
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
        <input type="checkbox" name="is_active" defaultChecked={product.is_active} /> نشط
      </label>
      <Submit label="حفظ التعديلات" />
      <Status state={state} />
    </form>
  );
}

export function DeleteProductButton({ productId }: { productId: string }) {
  return (
    <form action={deleteProductAction}>
      <input type="hidden" name="product_id" value={productId} />
      <ConfirmSubmitButton message="حذف المنتج وكل متغيراته وأسعاره؟ هذا لا يمكن التراجع عنه." style={danger}>حذف المنتج</ConfirmSubmitButton>
    </form>
  );
}

export function VariantActiveButton({ productId, variantId, active }: { productId: string; variantId: string; active: boolean }) {
  return (
    <form action={setVariantActiveAction}>
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="variant_id" value={variantId} />
      <input type="hidden" name="next" value={active ? "false" : "true"} />
      <button type="submit" style={mini}>{active ? "تعطيل" : "تفعيل"}</button>
    </form>
  );
}

export function ImageUploadForm({ productId }: { productId: string }) {
  const [state, action] = useFormState<ExtraState, FormData>(uploadProductImageAction, initial);
  return (
    <form action={action} style={{ display: "grid", gap: 6 }}>
      <input type="hidden" name="product_id" value={productId} />
      <label style={label}>الصورة (5MB كحد أقصى)<input type="file" name="file" accept="image/*" required style={input} /></label>
      <label style={label}>النص البديل<input name="alt_text" style={input} /></label>
      <label style={label}>الترتيب<input name="sort_order" type="number" defaultValue="0" style={input} /></label>
      <Submit label="رفع الصورة" />
      <Status state={state} />
    </form>
  );
}

export function DeleteImageButton({ productId, imageId, storagePath }: { productId: string; imageId: string; storagePath: string }) {
  return (
    <form action={deleteProductImageAction}>
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="image_id" value={imageId} />
      <input type="hidden" name="storage_path" value={storagePath} />
      <ConfirmSubmitButton message="حذف الصورة من المنتج والتخزين؟" style={danger}>حذف</ConfirmSubmitButton>
    </form>
  );
}

export function TaxLinkForm({ productId, variants, taxes }: { productId: string; variants: { id: string; label: string }[]; taxes: { id: string; name: string }[] }) {
  const [state, action] = useFormState<ExtraState, FormData>(addProductTaxAction, initial);
  if (!variants.length || !taxes.length) return <p style={err}>أضف متغيرًا وضريبة أولاً.</p>;
  return (
    <form action={action} style={{ display: "grid", gap: 6 }}>
      <input type="hidden" name="product_id" value={productId} />
      <label style={label}>المتغير<select name="variant_id" style={input}>{variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
      <label style={label}>الضريبة<select name="tax_id" style={input}>{taxes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <Submit label="ربط الضريبة" />
      <Status state={state} />
    </form>
  );
}

export function DeleteTaxButton({ productId, variantId, taxId }: { productId: string; variantId: string; taxId: string }) {
  return (
    <form action={removeProductTaxAction}>
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="variant_id" value={variantId} />
      <input type="hidden" name="tax_id" value={taxId} />
      <ConfirmSubmitButton message="إلغاء ربط الضريبة؟" style={danger}>إلغاء</ConfirmSubmitButton>
    </form>
  );
}

export function BundleItemForm({ productId, bundleVariants, componentVariants, units }: {
  productId: string;
  bundleVariants: { id: string; label: string }[];
  componentVariants: { id: string; label: string }[];
  units: { id: string; label: string }[];
}) {
  const [state, action] = useFormState<ExtraState, FormData>(addBundleItemAction, initial);
  if (!bundleVariants.length || !componentVariants.length) return <p style={err}>تحتاج متغيرًا للحزمة ومتغيرًا للمكوّن.</p>;
  return (
    <form action={action} style={{ display: "grid", gap: 6 }}>
      <input type="hidden" name="product_id" value={productId} />
      <label style={label}>متغير الحزمة<select name="bundle_variant_id" style={input}>{bundleVariants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
      <label style={label}>المكوّن<select name="component_variant_id" style={input}>{componentVariants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
      <label style={label}>الكمية<input name="quantity" type="number" min="0.000001" step="0.001" defaultValue="1" style={input} /></label>
      <label style={label}>الوحدة<select name="unit_id" style={input}><option value="">الوحدة الأساسية</option>{units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></label>
      <label style={label}>طريقة التسعير
        <select name="pricing_mode" style={input}>
          <option value="sum_components">مجموع المكوّنات</option>
          <option value="fixed_bundle_price">سعر ثابت</option>
        </select>
      </label>
      <Submit label="إضافة المكوّن" />
      <Status state={state} />
    </form>
  );
}

export function DeleteBundleItemButton({ productId, itemId }: { productId: string; itemId: string }) {
  return (
    <form action={deleteBundleItemAction}>
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="item_id" value={itemId} />
      <ConfirmSubmitButton message="حذف المكوّن من الحزمة؟" style={danger}>حذف</ConfirmSubmitButton>
    </form>
  );
}
