"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageUsersRoles } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type UsersRolesActionState = { error?: string; success?: string };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createRoleAction(_prev: UsersRolesActionState, formData: FormData): Promise<UsersRolesActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageUsersRoles(ctx)) return { error: "غير مصرح." };
  const name = text(formData.get("name"));
  const description = text(formData.get("description"));
  if (!name) return { error: "اسم الدور مطلوب." };

  const supabase = createClient();
  const { data, error } = await supabase.from("roles").insert({
    tenant_id: ctx.profile.tenant_id,
    name,
    description: description || null,
    is_system: false
  }).select("id, name, description, is_system").single();

  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "role.create", entityType: "role", entityId: data.id, after: data });
  revalidatePath("/app/settings/users-roles");
  return { success: "تم إنشاء الدور." };
}

export async function createUserAction(_prev: UsersRolesActionState, formData: FormData): Promise<UsersRolesActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageUsersRoles(ctx)) return { error: "غير مصرح." };
  const fullName = text(formData.get("full_name"));
  const email = text(formData.get("email"));
  const phone = text(formData.get("phone"));
  const branchId = text(formData.get("default_branch_id"));
  if (!fullName) return { error: "الاسم مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.from("users").insert({
    tenant_id: ctx.profile.tenant_id,
    full_name: fullName,
    email: email || null,
    phone: phone || null,
    default_branch_id: branchId || null,
    status: "active",
  }).select("id, full_name, email, status").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "user.create", entityType: "user", entityId: data.id, after: data });
  revalidatePath("/app/settings/users-roles");
  return { success: "تم إنشاء المستخدم (ربط تسجيل الدخول يتم عبر Supabase Auth)." };
}

export async function unassignRoleAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageUsersRoles(ctx)) return;
  const userId = text(formData.get("user_id"));
  const roleId = text(formData.get("role_id"));
  const branchId = text(formData.get("branch_id"));
  if (!userId || !roleId) return;
  const supabase = createClient();
  let query = supabase.from("user_roles").delete().eq("user_id", userId).eq("role_id", roleId);
  if (branchId) query = query.eq("branch_id", branchId);
  else query = query.is("branch_id", null);
  const { error } = await query;
  if (error) return;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "user_role.unassign", entityType: "user_role", entityId: userId, after: { user_id: userId, role_id: roleId, branch_id: branchId || null } });
  revalidatePath("/app/settings/users-roles");
}

export async function assignRoleAction(_prev: UsersRolesActionState, formData: FormData): Promise<UsersRolesActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageUsersRoles(ctx)) return { error: "غير مصرح." };

  const userId = text(formData.get("user_id"));
  const roleId = text(formData.get("role_id"));
  const branchId = text(formData.get("branch_id"));
  if (!userId || !roleId) return { error: "المستخدم والدور مطلوبان." };

  const supabase = createClient();
  const { data: user } = await supabase.from("users").select("id").eq("tenant_id", ctx.profile.tenant_id).eq("id", userId).maybeSingle();
  const { data: role } = await supabase.from("roles").select("id").eq("tenant_id", ctx.profile.tenant_id).eq("id", roleId).maybeSingle();
  if (!user || !role) return { error: "المستخدم أو الدور غير تابع لهذا المستأجر." };

  let branchValue: string | null = null;
  if (branchId) {
    const { data: branch } = await supabase.from("branches").select("id").eq("tenant_id", ctx.profile.tenant_id).eq("id", branchId).maybeSingle();
    if (!branch) return { error: "الفرع غير صالح." };
    branchValue = branch.id;
  }

  const { error } = await supabase.from("user_roles").insert({ user_id: userId, role_id: roleId, branch_id: branchValue });
  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "user_role.assign",
    entityType: "user_role",
    entityId: userId,
    after: { user_id: userId, role_id: roleId, branch_id: branchValue }
  });

  revalidatePath("/app/settings/users-roles");
  return { success: "تم ربط الدور بالمستخدم." };
}
