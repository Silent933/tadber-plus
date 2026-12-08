export type UUID = string;

export type UserRoleScope = "tenant" | "branch";

export interface Tenant {
  id: UUID;
  nameAr: string;
  nameEn?: string;
  defaultCurrencyCode?: string;
}

export interface PermissionCode {
  module: "core" | "pos" | "inventory" | "accounting" | "hr" | "crm" | "notifications";
  action: string;
  code: string; // e.g. pos.invoice.create
}
