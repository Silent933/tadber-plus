"use client";

import { useFormState, useFormStatus } from "react-dom";
import { assignRoleAction, createRoleAction, createUserAction, type UsersRolesActionState } from "./actions";

const initial: UsersRolesActionState = {};
function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} style={btn}>{pending ? "..." : label}</button>;
}

export function CreateRoleForm() {
  const [state, action] = useFormState(createRoleAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إنشاء دور</h2>
      <label style={label}>اسم الدور<input name="name" placeholder="Manager" required style={input} /></label>
      <label style={label}>الوصف<input name="description" placeholder="وصف اختياري" style={input} /></label>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Submit label="حفظ الدور" />
    </form>
  );
}

export function CreateUserForm({ branches }: { branches: Array<{ id: string; name: string }> }) {
  const [state, action] = useFormState(createUserAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>إنشاء مستخدم</h2>
      <label style={label}>الاسم الكامل<input name="full_name" required style={input} /></label>
      <label style={label}>البريد<input name="email" type="email" style={input} /></label>
      <label style={label}>الهاتف<input name="phone" style={input} /></label>
      <label style={label}>الفرع الافتراضي
        <select name="default_branch_id" style={input} defaultValue="">
          <option value="">بدون</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Submit label="حفظ المستخدم" />
    </form>
  );
}

export function AssignRoleForm({ users, roles, branches }: {
  users: Array<{ id: string; label: string }>;
  roles: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string }>;
}) {
  const [state, action] = useFormState(assignRoleAction, initial);
  return (
    <form action={action} style={card}>
      <h2 style={h2}>ربط دور بمستخدم</h2>
      <label style={label}>المستخدم
        <select name="user_id" style={input} required defaultValue="">
          <option value="" disabled>اختر مستخدمًا</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </select>
      </label>
      <label style={label}>الدور
        <select name="role_id" style={input} required defaultValue="">
          <option value="" disabled>اختر دورًا</option>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      <label style={label}>الفرع (اختياري)
        <select name="branch_id" style={input} defaultValue="">
          <option value="">كل الفروع / بدون تحديد فرع</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      {state.error ? <p style={err}>{state.error}</p> : null}
      {state.success ? <p style={ok}>{state.success}</p> : null}
      <Submit label="ربط الدور" />
    </form>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 12 };
const h2: React.CSSProperties = { margin: 0, fontSize: 18 };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 14 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 8, padding: "10px 12px", fontSize: 14, background: "#fff" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "10px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 14, width: "fit-content" };
const err: React.CSSProperties = { margin: 0, color: "#b42318", fontSize: 13 };
const ok: React.CSSProperties = { margin: 0, color: "#166534", fontSize: 13 };
