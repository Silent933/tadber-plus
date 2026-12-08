"use client";

import { useFormState, useFormStatus } from "react-dom";
import { bootstrapTenantAction, type BootstrapState } from "./actions";

const initialState: BootstrapState = {};

function SubmitButton() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} style={buttonStyle}>{pending ? "جارٍ الإنشاء..." : "إنشاء الشركة والبدء"}</button>;
}

export function OnboardingForm({ defaultEmail, defaultName }: { defaultEmail: string | null; defaultName: string }) {
  const [state, formAction] = useFormState(bootstrapTenantAction, initialState);

  return (
    <form action={formAction} style={cardStyle}>
      <p style={{ margin: 0, color: "#555", fontSize: 14 }}>
        الحساب: <strong>{defaultEmail ?? "بدون بريد"}</strong>
      </p>
      <label style={labelStyle}>اسم المدير
        <input name="fullName" defaultValue={defaultName} required style={inputStyle} />
      </label>
      <label style={labelStyle}>اسم الشركة (عربي)
        <input name="companyNameAr" placeholder="مثال: محل الوفا لمستحضرات التجميل" required style={inputStyle} />
      </label>
      <label style={labelStyle}>اسم الشركة (إنجليزي - اختياري)
        <input name="companyNameEn" placeholder="Al Wafa Cosmetics" style={inputStyle} />
      </label>
      <label style={labelStyle}>اسم الفرع الرئيسي
        <input name="branchName" defaultValue="الفرع الرئيسي" style={inputStyle} />
      </label>
      <label style={labelStyle}>العملة الأساسية (ISO)
        <input name="currency" defaultValue="SYP" maxLength={3} style={inputStyle} />
      </label>
      {state.error ? <p style={errorStyle}>{state.error}</p> : null}
      <SubmitButton />
    </form>
  );
}

const cardStyle: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 20, display: "grid", gap: 12, maxWidth: 720 };
const labelStyle: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const inputStyle: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14 };
const buttonStyle: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14 };
const errorStyle: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
