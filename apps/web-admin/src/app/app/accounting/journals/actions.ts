"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageAccounting } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { friendlyAccountingError } from "../action-errors";

export type JournalActionState = { error?: string; success?: string; result?: unknown };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createJournalAction(_prev: JournalActionState, formData: FormData): Promise<JournalActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const lines = [1,2,3,4].map((i) => ({
    account_id: text(formData.get(`line_${i}_account_id`)) || null,
    debit: Number(text(formData.get(`line_${i}_debit`)) || "0"),
    credit: Number(text(formData.get(`line_${i}_credit`)) || "0"),
    note: text(formData.get(`line_${i}_note`)) || null,
  })).filter((l) => l.account_id && ((l.debit ?? 0) > 0 || (l.credit ?? 0) > 0));

  if (lines.length < 2) return { error: "أدخل سطرين على الأقل (مدين/دائن)." };

  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_create_journal", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      entry_date: text(formData.get("entry_date")) || new Date().toISOString().slice(0,10),
      description: text(formData.get("description")) || null,
      currency_code: text(formData.get("currency_code")) || "USD",
      exchange_rate: Number(text(formData.get("exchange_rate")) || "1"),
      source_type: "manual",
      lines,
    },
  });
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "accounting.journal.create", entityType: "journal_entry", entityId: (data as any)?.journal_entry_id ?? null, after: data });
  revalidatePath("/app/accounting/journals");
  return { success: "تم إنشاء القيد (مسودة).", result: data };
}

export async function postJournalAction(_prev: JournalActionState, formData: FormData): Promise<JournalActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const id = text(formData.get("journal_entry_id"));
  if (!id) return { error: "journal_entry_id مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_post_journal", { p: { tenant_id: ctx.profile.tenant_id, journal_entry_id: id } });
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "accounting.journal.post", entityType: "journal_entry", entityId: id, after: data });
  revalidatePath("/app/accounting/journals");
  return { success: "تم ترحيل القيد.", result: data };
}

export async function reverseJournalAction(_prev: JournalActionState, formData: FormData): Promise<JournalActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const id = text(formData.get("journal_entry_id"));
  const reason = text(formData.get("reason"));
  if (!id) return { error: "journal_entry_id مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_reverse_journal", { p: { tenant_id: ctx.profile.tenant_id, journal_entry_id: id, reason: reason || null } });
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "accounting.journal.reverse", entityType: "journal_entry", entityId: id, after: data });
  revalidatePath("/app/accounting/journals");
  return { success: "تم إنشاء قيد عكسي.", result: data };
}
