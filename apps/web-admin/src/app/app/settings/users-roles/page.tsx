import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageUsersRoles } from "@/lib/guards";
import { AssignRoleForm, CreateRoleForm, CreateUserForm } from "./users-roles-forms";
import { RowActions } from "@/components/row-actions";
import { unassignRoleAction } from "./actions";
import { ConfirmSubmitButton } from "@/components/ui-client";

export default async function UsersRolesSettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageUsersRoles(ctx)) redirect("/app/settings");
  const supabase = createClient();

  const [{ data: users }, { data: roles }, { data: branches }, { data: userRoles }] = await Promise.all([
    supabase.from("users").select("id, full_name, email, status").eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: true }),
    supabase.from("roles").select("id, name, description, is_system").eq("tenant_id", ctx.profile.tenant_id).order("created_at", { ascending: true }),
    supabase.from("branches").select("id, name").eq("tenant_id", ctx.profile.tenant_id).order("name", { ascending: true }),
    supabase.from("user_roles").select("user_id, role_id, branch_id, created_at").order("created_at", { ascending: false })
  ]);

  const userMap = new Map((users ?? []).map((u) => [u.id, u]));
  const roleMap = new Map((roles ?? []).map((r) => [r.id, r]));
  const branchMap = new Map((branches ?? []).map((b) => [b.id, b]));
  const visibleUserRoles = (userRoles ?? []).filter((ur) => userMap.has(ur.user_id));

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← الرجوع للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>المستخدمون والأدوار</h1>
      <p style={{ marginTop: 0, color: "#666" }}>P1: إنشاء أدوار وربط المستخدمين بالأدوار (صلاحية Owner/Admin).</p>

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", marginBottom: 16 }}>
        <CreateUserForm branches={(branches ?? []).map((b) => ({ id: b.id, name: b.name }))} />
        <CreateRoleForm />
        <AssignRoleForm
          users={(users ?? []).map((u) => ({ id: u.id, label: `${u.full_name}${u.email ? ` (${u.email})` : ""}` }))}
          roles={(roles ?? []).map((r) => ({ id: r.id, name: r.name }))}
          branches={(branches ?? []).map((b) => ({ id: b.id, name: b.name }))}
        />
      </div>

      <section style={card}>
        <h2 style={h2}>المستخدمون داخل الشركة</h2>
        <div style={{ overflowX: "auto" }}><table style={table}>
          <thead><tr><th style={th}>الاسم</th><th style={th}>البريد</th><th style={th}>الحالة</th><th style={th}>المعرف</th><th style={th}>إجراءات</th></tr></thead>
          <tbody>
            {(users ?? []).map((u) => (
              <tr key={u.id}>
                <td style={td}>{u.full_name}</td>
                <td style={td}>{u.email ?? "-"}</td>
                <td style={td}>{u.status}</td>
                <td style={td}><code>{u.id.slice(0, 8)}</code></td>
                <td style={td}><RowActions table="users" id={u.id} row={{ ...u, is_owner: u.id === ctx.profile.id }} fields={[{ name: "full_name", label: "الاسم" }, { name: "email", label: "البريد" }, { name: "phone", label: "الهاتف" }]} activeField="status" /></td>
              </tr>
            ))}
            {!users?.length ? <tr><td style={td} colSpan={5}>لا يوجد مستخدمون.</td></tr> : null}
          </tbody>
        </table></div>
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h2 style={h2}>الأدوار</h2>
        <div style={{ overflowX: "auto" }}><table style={table}>
          <thead><tr><th style={th}>الاسم</th><th style={th}>الوصف</th><th style={th}>نوعه</th><th style={th}>إجراءات</th></tr></thead>
          <tbody>
            {(roles ?? []).map((r) => (
              <tr key={r.id}>
                <td style={td}>{r.name}</td>
                <td style={td}>{r.description ?? "-"}</td>
                <td style={td}>{r.is_system ? "System" : "Custom"}</td>
                <td style={td}><RowActions table="roles" id={r.id} row={r} fields={[{ name: "name", label: "الاسم" }, { name: "description", label: "الوصف" }]} activeField="" /></td>
              </tr>
            ))}
            {!roles?.length ? <tr><td style={td} colSpan={4}>لا توجد أدوار.</td></tr> : null}
          </tbody>
        </table></div>
      </section>

      <section style={{ ...card, marginTop: 16 }}>
        <h2 style={h2}>ربط المستخدمين بالأدوار</h2>
        <div style={{ overflowX: "auto" }}><table style={table}>
          <thead><tr><th style={th}>المستخدم</th><th style={th}>الدور</th><th style={th}>الفرع</th><th style={th}>إجراءات</th></tr></thead>
          <tbody>
            {visibleUserRoles.map((ur, i) => (
              <tr key={`${ur.user_id}-${ur.role_id}-${ur.branch_id ?? "all"}-${i}`}>
                <td style={td}>{userMap.get(ur.user_id)?.full_name ?? ur.user_id}</td>
                <td style={td}>{roleMap.get(ur.role_id)?.name ?? ur.role_id}</td>
                <td style={td}>{ur.branch_id ? (branchMap.get(ur.branch_id)?.name ?? ur.branch_id) : "كل الفروع"}</td>
                <td style={td}>
                  <form action={unassignRoleAction}>
                    <input type="hidden" name="user_id" value={ur.user_id} />
                    <input type="hidden" name="role_id" value={ur.role_id} />
                    <input type="hidden" name="branch_id" value={ur.branch_id ?? ""} />
                    <ConfirmSubmitButton message="إلغاء إسناد هذا الدور؟" style={{ border: "1px solid #c88", borderRadius: 6, padding: "3px 7px", background: "#fff5f5", color: "#a11", cursor: "pointer", fontSize: 11 }}>إلغاء الإسناد</ConfirmSubmitButton>
                  </form>
                </td>
              </tr>
            ))}
            {!visibleUserRoles.length ? <tr><td style={td} colSpan={4}>لا توجد ارتباطات بعد.</td></tr> : null}
          </tbody>
        </table></div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", borderBottom: "1px solid #ddd", padding: "8px 6px" };
const td: React.CSSProperties = { borderBottom: "1px solid #f0f0f0", padding: "8px 6px", verticalAlign: "top" };
