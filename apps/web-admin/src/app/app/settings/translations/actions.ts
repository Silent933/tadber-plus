"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function saveTranslationAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const locale = text(formData.get("locale"));
  const key = text(formData.get("key"));
  const value = text(formData.get("value"));
  if (!(locale === "ar" || locale === "en") || !key || !value) return;

  const supabase = createClient();
  const { data: before } = await supabase
    .from("ui_translations")
    .select("*")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("locale", locale)
    .eq("key", key)
    .maybeSingle();

  const { data, error } = await supabase
    .from("ui_translations")
    .upsert({
      tenant_id: ctx.profile.tenant_id,
      locale,
      key,
      value,
      is_active: formData.get("is_active") === "on",
      updated_by: ctx.profile.id,
    }, { onConflict: "tenant_id,locale,key" })
    .select("*")
    .single();
  if (error) return;

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: before ? "ui_translation.update" : "ui_translation.create",
    entityType: "ui_translation",
    entityId: data.id,
    before,
    after: data,
  });
  revalidatePath("/", "layout");
  revalidatePath("/app/settings/translations");
}

export async function deleteTranslationAction(formData: FormData): Promise<void> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return;
  const id = text(formData.get("id"));
  if (!id) return;
  const supabase = createClient();
  const { data: before } = await supabase
    .from("ui_translations")
    .select("*")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("id", id)
    .maybeSingle();
  if (!before) return;
  const { error } = await supabase.from("ui_translations").delete().eq("tenant_id", ctx.profile.tenant_id).eq("id", id);
  if (error) return;
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "ui_translation.delete", entityType: "ui_translation", entityId: id, before });
  revalidatePath("/", "layout");
  revalidatePath("/app/settings/translations");
}
