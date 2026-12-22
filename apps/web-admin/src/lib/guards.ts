import { redirect } from "next/navigation";
import { getSessionContext, type SessionContext } from "@/lib/auth";
import { hasPublicSupabaseEnv } from "@/lib/env";

export type AuthedContext = SessionContext & {
  authUser: NonNullable<SessionContext["authUser"]>;
  profile: NonNullable<SessionContext["profile"]>;
};

export async function requireAuthedContext(): Promise<AuthedContext> {
  if (!hasPublicSupabaseEnv()) redirect("/login");
  const ctx = await getSessionContext();
  if (!ctx.authUser) redirect("/login");
  if (!ctx.profile) redirect("/onboarding");
  return ctx as AuthedContext;
}

function hasAnyRole(ctx: SessionContext, roleNames: string[]): boolean {
  const allowed = new Set(roleNames.map((name) => name.toLowerCase()));
  return ctx.memberships.some((m) => allowed.has(m.role_name.toLowerCase()));
}

export function isOwner(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner"]);
}

export function canManageSettings(ctx: SessionContext): boolean {
  // P1 simplification (post-RLS): Owner/Admin/Manager can manage tenant settings.
  // Fine-grained permissions from docs/PERMISSIONS-MATRIX.md come later.
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager"]);
}

export function canManageUsersRoles(ctx: SessionContext): boolean {
  // P1 simplification: user/role administration is restricted to Owner/Admin.
  return hasAnyRole(ctx, ["Owner", "Admin"]);
}

export function canViewAudit(ctx: SessionContext): boolean {
  // P1 simplification: settings admins/managers can view audit; RLS still enforces tenant scope.
  return canManageSettings(ctx);
}

export function canManageCatalog(ctx: SessionContext): boolean {
  return canManageSettings(ctx);
}

export function canManageInventory(ctx: SessionContext): boolean {
  return canManageSettings(ctx);
}

export function canUsePos(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Cashier", "Sales"]);
}

export function canViewAccounting(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Accountant", "Viewer"]);
}

export function canManageAccounting(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Accountant"]);
}

export function canCloseAccountingPeriod(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Accountant"]);
}

export function canReopenAccountingPeriod(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin"]);
}

export function canViewCrm(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Accountant", "Sales", "Viewer"]);
}

export function canManageCrm(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Sales"]);
}

export function canViewHr(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Accountant", "HR Manager", "HR_Manager", "Viewer"]);
}

export function canManageHr(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "HR Manager", "HR_Manager"]);
}

export function canApproveHr(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "HR Manager", "HR_Manager"]);
}

export function canManagePayroll(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "HR Manager", "HR_Manager"]);
}

export function canViewNotifications(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager", "Accountant", "Sales", "HR Manager", "HR_Manager", "Viewer"]);
}

export function canManageNotifications(ctx: SessionContext): boolean {
  return hasAnyRole(ctx, ["Owner", "Admin", "Manager"]);
}
