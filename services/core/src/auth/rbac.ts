import type { RequestContext } from "./types.ts";

function hasRole(ctx: RequestContext, roleNames: string[]): boolean {
  const allowed = new Set(roleNames.map((r) => r.toLowerCase()));
  return ctx.memberships.some((m) => allowed.has(m.role_name.toLowerCase()));
}

// Scaffold mode: when auth is disabled there is no user context.
// Protected routes are already blocked when AUTH_REQUIRED=true.
function isAnonymous(ctx: RequestContext): boolean {
  return !ctx.authUser && ctx.memberships.length === 0;
}

const READ_ROLES = ["Owner", "Admin", "Manager", "Inventory Manager", "Accountant", "Cashier", "Viewer"];
const MANAGE_CATALOG_ROLES = ["Owner", "Admin", "Manager", "Inventory Manager"];
const MANAGE_INVENTORY_ROLES = ["Owner", "Admin", "Manager", "Inventory Manager"];
const APPROVE_ROLES = ["Owner", "Admin", "Manager"];
const ACCOUNTING_READ_ROLES = ["Owner", "Admin", "Manager", "Accountant", "Viewer"];
const ACCOUNTING_WRITE_ROLES = ["Owner", "Admin", "Manager", "Accountant"];
const ACCOUNTING_POST_ROLES = ["Owner", "Admin", "Manager", "Accountant"];
const CRM_READ_ROLES = ["Owner", "Admin", "Manager", "Accountant", "Sales", "Viewer"];
const CRM_WRITE_ROLES = ["Owner", "Admin", "Manager", "Sales"];
const HR_READ_ROLES = ["Owner", "Admin", "Manager", "Accountant", "HR Manager", "HR_Manager", "Viewer"];
const HR_WRITE_ROLES = ["Owner", "Admin", "Manager", "HR Manager", "HR_Manager"];
const HR_APPROVE_ROLES = ["Owner", "Admin", "Manager", "HR Manager", "HR_Manager"];
const HR_PAYROLL_ROLES = ["Owner", "Admin", "HR Manager", "HR_Manager"];
const NOTIFICATIONS_READ_ROLES = ["Owner", "Admin", "Manager", "Accountant", "Sales", "HR Manager", "HR_Manager", "Viewer"];
const NOTIFICATIONS_WRITE_ROLES = ["Owner", "Admin", "Manager"];

export function canRead(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, READ_ROLES); }
export function canManageCatalog(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, MANAGE_CATALOG_ROLES); }
export function canImportCatalog(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, MANAGE_CATALOG_ROLES); }
export function canManageInventory(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, MANAGE_INVENTORY_ROLES); }
export function canApproveInventory(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, APPROVE_ROLES); }
export function canOverrideNegativeStock(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, ["Owner", "Admin", "Manager"]); }
export function canUsePos(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, ["Owner", "Admin", "Manager", "Cashier", "Sales"]); }
export function canReadAccounting(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, ACCOUNTING_READ_ROLES); }
export function canManageAccounting(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, ACCOUNTING_WRITE_ROLES); }
export function canPostAccounting(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, ACCOUNTING_POST_ROLES); }
export function canCloseAccountingPeriod(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, ["Owner", "Admin", "Manager", "Accountant"]); }
export function canReopenAccountingPeriod(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, ["Owner", "Admin"]); }
export function canReadCrm(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, CRM_READ_ROLES); }
export function canManageCrm(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, CRM_WRITE_ROLES); }
export function canReadHr(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, HR_READ_ROLES); }
export function canManageHr(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, HR_WRITE_ROLES); }
export function canApproveHr(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, HR_APPROVE_ROLES); }
export function canManagePayroll(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, HR_PAYROLL_ROLES); }
export function canReadNotifications(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, NOTIFICATIONS_READ_ROLES); }
export function canManageNotifications(ctx: RequestContext): boolean { return isAnonymous(ctx) || hasRole(ctx, NOTIFICATIONS_WRITE_ROLES); }

// Backward-compatible names used by earlier scaffold files
export function canReadCatalog(ctx: RequestContext): boolean { return canRead(ctx); }
