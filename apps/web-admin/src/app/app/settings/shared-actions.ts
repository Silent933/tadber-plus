"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings, canManageUsersRoles } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type SharedActionState = { error?: string; success?: string };

type TableSpec = {
  path: string;
  activeField?: "is_active" | "status";
  activeValue?: unknown;
  inactiveValue?: unknown;
  fields: string[];
  protected?: (row: any) => boolean;
  rolesOnly?: boolean;
};

const TABLES: Record<string, TableSpec> = {
  taxes: { path: "/app/settings/taxes", activeField: "is_active", activeValue: true, inactiveValue: false, fields: ["name", "rate_type", "rate_value", "is_inclusive", "is_active", "applies_to"] },
  payment_methods: { path: "/app/settings/payment-methods", activeField: "is_active", activeValue: true, inactiveValue: false, fields: ["name", "type", "config_json", "is_active"] },
  sequences: { path: "/app/settings/sequences", fields: ["prefix", "next_number", "padding", "reset_policy"] },
  users: { path: "/app/settings/users-roles", activeField: "status", activeValue: "active", inactiveValue: "inactive", fields: ["full_name", "email", "phone", "default_branch_id"], rolesOnly: true, protected: (r) => r?.is_owner === true },
  roles: { path: "/app/settings/users-roles", fields: ["name", "description"], rolesOnly: true, protected: (r) => r?.is_system === true },
  units: { path: "/app/catalog/units", activeField: "is_active", activeValue: true, inactiveValue: false, fields: ["name_ar", "name_en", "code"] },
  products: { path: "/app/catalog/products", activeField: "is_active", activeValue: true, inactiveValue: false, fields: ["name_ar", "name_en"] },
  categories: { path: "/app/catalog/categories", activeField: "is_active", activeValue: true, inactiveValue: false, fields: ["name_ar", "name_en", "parent_id", "sort_order"] },
  price_lists: { path: "/app/catalog/price-lists", activeField: "is_active", activeValue: true, inactiveValue: false, fields: ["name_ar", "name_en", "is_default"] },
  scale_barcode_rules: { path: "/app/catalog/scale-barcode-rules", activeField: "is_active", activeValue: true, inactiveValue: false, fields: ["name_ar", "name_en", "barcode_type", "regex_pattern", "weight_group", "price_group", "priority"] },
};

function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

async function authorize(table: string) {
  const spec = TABLES[table];
  if (!spec) return null;
  const ctx = await requireAuthedContext();
  const ok = spec.rolesOnly ? canManageUsersRoles(ctx) : canManageSettings(ctx);
  if (!ok) return null;
  return { ctx, spec };
}

export async function toggleSettingAction(formData: FormData): Promise<void> {
  const table = text(formData.get("table"));
  const auth = await authorize(table);
  if (!auth || !auth.spec.activeField) return;
  const id = text(formData.get("id"));
  const next = text(formData.get("next")) === "true";
  if (!id) return;
  const supabase = createClient();
  const { data: before } = await supabase.from(table).select("*").eq("tenant_id", auth.ctx.profile.tenant_id).eq("id", id).maybeSingle();
  if (!before || auth.spec.protected?.(before)) return;
  const { data, error } = await supabase.from(table)
    .update({ [auth.spec.activeField]: next ? auth.spec.activeValue : auth.spec.inactiveValue, updated_at: new Date().toISOString() })
    .eq("tenant_id", auth.ctx.profile.tenant_id).eq("id", id).select("*").single();
  if (error) return;
  await writeAuditLog({ tenantId: auth.ctx.profile.tenant_id, actorUserId: auth.ctx.profile.id, action: `${table}.${next ? "activate" : "deactivate"}`, entityType: table, entityId: id, before, after: data });
  revalidatePath(auth.spec.path);
  revalidatePath("/app");
}

export async function deleteSettingAction(formData: FormData): Promise<void> {
  const table = text(formData.get("table"));
  const auth = await authorize(table);
  if (!auth) return;
  const id = text(formData.get("id"));
  if (!id) return;
  const supabase = createClient();
  const { data: before } = await supabase.from(table).select("*").eq("tenant_id", auth.ctx.profile.tenant_id).eq("id", id).maybeSingle();
  if (!before || auth.spec.protected?.(before)) return;
  const { error } = await supabase.from(table).delete().eq("tenant_id", auth.ctx.profile.tenant_id).eq("id", id);
  if (error) return;
  await writeAuditLog({ tenantId: auth.ctx.profile.tenant_id, actorUserId: auth.ctx.profile.id, action: `${table}.delete`, entityType: table, entityId: id, before });
  revalidatePath(auth.spec.path);
  revalidatePath("/app");
}

export async function updateSettingAction(_prev: SharedActionState, formData: FormData): Promise<SharedActionState> {
  const table = text(formData.get("table"));
  const auth = await authorize(table);
  if (!auth) return { error: "غير مصرح." };
  const id = text(formData.get("id"));
  if (!id) return { error: "معرّف السجل مفقود." };
  let values: Record<string, any>;
  try {
    const parsed = JSON.parse(text(formData.get("values_json")));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "قيم التعديل غير صالحة." };
    values = parsed;
  } catch { return { error: "قيم التعديل غير صالحة." }; }

  const allowed: Record<string, any> = {};
  for (const field of auth.spec.fields) {
    if (Object.prototype.hasOwnProperty.call(values, field)) allowed[field] = values[field];
  }
  if (Object.keys(allowed).length === 0) return { error: "لا توجد حقول صالحة للتعديل." };
  if (allowed.rate_value != null) allowed.rate_value = Number(allowed.rate_value);
  if (allowed.next_number != null) allowed.next_number = Number(allowed.next_number);
  if (allowed.padding != null) allowed.padding = Number(allowed.padding);
  if (allowed.sort_order != null) allowed.sort_order = Number(allowed.sort_order);
  if (allowed.priority != null) allowed.priority = Number(allowed.priority);
  if (typeof allowed.config_json === "string") {
    try { allowed.config_json = JSON.parse(allowed.config_json || "{}"); } catch { return { error: "config_json غير صالح." }; }
  }

  const supabase = createClient();
  const { data: before } = await supabase.from(table).select("*").eq("tenant_id", auth.ctx.profile.tenant_id).eq("id", id).maybeSingle();
  if (!before || auth.spec.protected?.(before)) return { error: "لا يمكن تعديل هذا السجل." };
  const { data, error } = await supabase.from(table).update({ ...allowed, updated_at: new Date().toISOString() })
    .eq("tenant_id", auth.ctx.profile.tenant_id).eq("id", id).select("*").single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: auth.ctx.profile.tenant_id, actorUserId: auth.ctx.profile.id, action: `${table}.update`, entityType: table, entityId: id, before, after: data });
  revalidatePath(auth.spec.path);
  revalidatePath("/app");
  return { success: "تم حفظ التعديلات." };
}
