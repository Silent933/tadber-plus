"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type TerminalActionState = { error?: string; success?: string };

function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function revalidate() {
  revalidatePath("/app/settings/pos-terminals");
  revalidatePath("/app/pos");
}

export async function createPosTerminalAction(_prev: TerminalActionState, formData: FormData): Promise<TerminalActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const code = text(formData.get("code")).toUpperCase();
  const name = text(formData.get("name"));
  const branchId = text(formData.get("branch_id"));
  const warehouseId = text(formData.get("warehouse_id"));
  if (!code) return { error: "رمز الطرفية مطلوب." };

  const supabase = createClient();
  const { data, error } = await supabase.from("pos_terminals").insert({
    tenant_id: ctx.profile.tenant_id,
    branch_id: branchId || null,
    warehouse_id: warehouseId || null,
    code,
    name: name || null,
    is_active: true,
    created_by: ctx.profile.id
  }).select("id, code, name, branch_id, warehouse_id, is_active").single();

  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "pos_terminal.create", entityType: "pos_terminal", entityId: data.id, after: data });
  revalidate();
  return { success: "تمت إضافة الطرفية." };
}

export async function togglePosTerminalActiveAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const id = text(formData.get("id"));
  const next = text(formData.get("next")) === "true";
  if (!id) return;

  const supabase = createClient();
  const { data: before } = await supabase.from("pos_terminals")
    .select("id, code, name, branch_id, warehouse_id, is_active")
    .eq("tenant_id", ctx.profile.tenant_id).eq("id", id).maybeSingle();
  if (!before) return;

  const { data } = await supabase.from("pos_terminals").update({ is_active: next })
    .eq("tenant_id", ctx.profile.tenant_id).eq("id", id)
    .select("id, code, name, branch_id, warehouse_id, is_active").maybeSingle();
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: next ? "pos_terminal.activate" : "pos_terminal.deactivate", entityType: "pos_terminal", entityId: id, before, after: data });
  revalidate();
}
