"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageAccounting } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { friendlyAccountingError } from "../action-errors";

export type PostingActionState = { error?: string; success?: string; result?: unknown };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createPostingRuleAction(_prev: PostingActionState, formData: FormData): Promise<PostingActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const eventType = text(formData.get("event_type"));
  const debitAccountId = text(formData.get("debit_account_id"));
  const creditAccountId = text(formData.get("credit_account_id"));
  const sourceType = text(formData.get("source_type")) || "pos";
  if (!eventType) return { error: "نوع الحدث مطلوب." };
  if (!debitAccountId || !creditAccountId) return { error: "حسابا المدين والدائن مطلوبان." };
  if (debitAccountId === creditAccountId) return { error: "يجب أن يكون حساب المدين مختلفًا عن حساب الدائن." };
  if (!["pos", "purchase", "payroll", "inventory"].includes(sourceType)) return { error: "مصدر القيد غير صالح." };

  const supabase = createClient();
  const { data, error } = await supabase.from("accounting_posting_rules").insert({
    tenant_id: ctx.profile.tenant_id,
    event_type: eventType,
    debit_account_id: debitAccountId,
    credit_account_id: creditAccountId,
    source_type: sourceType,
    description: text(formData.get("description")) || null,
    created_by: ctx.profile.id,
  }).select("id,event_type,source_type").single();
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "accounting.posting_rule.create", entityType: "accounting_posting_rule", entityId: data.id, after: data });
  revalidatePath("/app/accounting/auto-posting");
  return { success: "تم إنشاء قاعدة الترحيل.", result: data };
}

export async function togglePostingRuleAction(_prev: PostingActionState, formData: FormData): Promise<PostingActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const id = text(formData.get("rule_id"));
  const isActive = text(formData.get("is_active")) === "true";
  if (!id) return { error: "معرّف القاعدة مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.from("accounting_posting_rules")
    .update({ is_active: isActive })
    .eq("id", id).eq("tenant_id", ctx.profile.tenant_id)
    .select("id,is_active").single();
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "accounting.posting_rule.toggle", entityType: "accounting_posting_rule", entityId: id, after: data });
  revalidatePath("/app/accounting/auto-posting");
  return { success: isActive ? "تم تفعيل القاعدة." : "تم تعطيل القاعدة.", result: data };
}

export async function processAccountingEventAction(_prev: PostingActionState, formData: FormData): Promise<PostingActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const suppliedEventId = text(formData.get("event_id"));
  const eventId = suppliedEventId || randomUUID();
  const eventType = text(formData.get("event_type"));
  const amount = Number(text(formData.get("amount")) || "0");
  const occurredAt = text(formData.get("occurred_at")) || new Date().toISOString().slice(0, 10);
  if (!eventType) return { error: "نوع الحدث مطلوب." };
  if (!(amount > 0)) return { error: "المبلغ يجب أن يكون أكبر من صفر." };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) {
    return { error: "معرّف الحدث يجب أن يكون UUID صالحًا." };
  }

  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_process_event", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      event_id: eventId,
      event_type: eventType,
      occurred_at: occurredAt,
      source: "web-admin",
      amount,
      currency_code: text(formData.get("currency_code")) || "USD",
      description: text(formData.get("description")) || null,
    },
  });
  if (error) return { error: friendlyAccountingError(error.message) };
  const result = (data ?? {}) as { status?: string; error?: string; journal_entry_id?: string };
  if (result.status === "failed" || result.status === "ignored") {
    return { error: friendlyAccountingError(result.error ?? "تعذّر معالجة الحدث."), result };
  }
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "accounting.event.process", entityType: "accounting_event", entityId: eventId, after: result });
  revalidatePath("/app/accounting/auto-posting");
  revalidatePath("/app/accounting/journals");
  return {
    success: result.status === "duplicate" ? "تمت معالجة هذا الحدث سابقًا؛ لم يُنشأ قيد جديد." : "تم إنشاء القيد وترحيله تلقائيًا.",
    result,
  };
}
