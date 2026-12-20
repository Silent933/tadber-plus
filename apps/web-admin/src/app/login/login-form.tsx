"use client";

import { useFormState, useFormStatus } from "react-dom";
import { signInAction, signUpAction, type ActionState } from "./actions";

const initialState: ActionState = {};

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} style={buttonStyle}>
      {pending ? "..." : label}
    </button>
  );
}

export function LoginForms() {
  const [signInState, signInFormAction] = useFormState(signInAction, initialState);
  const [signUpState, signUpFormAction] = useFormState(signUpAction, initialState);

  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,280px),1fr))" }}>
      <form action={signInFormAction} style={cardStyle}>
        <h2 style={h2Style}>تسجيل الدخول</h2>
        <label style={labelStyle}>البريد الإلكتروني
          <input name="email" type="email" required style={inputStyle} />
        </label>
        <label style={labelStyle}>كلمة المرور
          <input name="password" type="password" required style={inputStyle} />
        </label>
        {signInState.error ? <p style={errorStyle}>{signInState.error}</p> : null}
        <SubmitButton label="دخول" />
      </form>

      <form action={signUpFormAction} style={cardStyle}>
        <h2 style={h2Style}>إنشاء حساب مدير (أول مرة)</h2>
        <label style={labelStyle}>الاسم الكامل
          <input name="fullName" type="text" required style={inputStyle} />
        </label>
        <label style={labelStyle}>البريد الإلكتروني
          <input name="email" type="email" required style={inputStyle} />
        </label>
        <label style={labelStyle}>كلمة المرور
          <input name="password" type="password" minLength={8} required style={inputStyle} />
        </label>
        {signUpState.error ? <p style={errorStyle}>{signUpState.error}</p> : null}
        {signUpState.success ? <p style={successStyle}>{signUpState.success}</p> : null}
        <SubmitButton label="إنشاء حساب" />
      </form>
    </div>
  );
}

const cardStyle: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 20, display: "grid", gap: 12 };
const h2Style: React.CSSProperties = { margin: 0, fontSize: 20 };
const labelStyle: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const inputStyle: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14 };
const buttonStyle: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14 };
const errorStyle: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const successStyle: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
