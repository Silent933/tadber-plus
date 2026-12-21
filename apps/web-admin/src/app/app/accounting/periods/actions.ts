"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageAccounting, canCloseAccountingPeriod, canReopenAccountingPeriod } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { friendlyAccountingError } from "../action-errors";

export type PeriodActionState = { error?: string; success?: string; result?: unknown };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createFiscalPeriodAction(_prev: PeriodActionState, formData: FormData): Promise<PeriodActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const name = text(formData.get("name"));
  const startDate = text(formData.get("start_date"));
  const endDate = text(formData.get("end_date"));
  if (!name) return { error: "اسم الفترة مطلوب." };
  if (!startDate || !endDate) return { error: "تاريخ البداية والنهاية مطلوبان." };
  if (endDate < startDate) return { error: "تاريخ النهاية يجب أن يكون بعد البداية." };

  const supabase = createClient();
  const payload = { tenant_id: ctx.profile.tenant_id, name, start_date: startDate, end_date: endDate, status: "open" };
  const { data, error } = await supabase.from("fiscal_periods").insert(payload).select("id,name,start_date,end_date,status").single();
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "fiscal_period.create", entityType: "fiscal_period", entityId: data.id, after: data });
  revalidatePath("/app/accounting/periods");
  return { success: "تم إنشاء الفترة المالية.", result: data };
}

export async function closeFiscalPeriodAction(_prev: PeriodActionState, formData: FormData): Promise<PeriodActionState> {
  const ctx = await requireAuthedContext();
  if (!canCloseAccountingPeriod(ctx)) return { error: "غير مصرح." };
  const periodId = text(formData.get("period_id"));
  const reason = text(formData.get("reason"));
  if (!periodId) return { error: "period_id مطلوب." };
  if (!reason) return { error: "سبب الإغلاق مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_close_period", { p: { tenant_id: ctx.profile.tenant_id, period_id: periodId } });
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "fiscal_period.close", entityType: "fiscal_period", entityId: periodId, after: data, reason });
  revalidatePath("/app/accounting/periods");
  return { success: "تم إغلاق الفترة المالية.", result: data };
}

export async function lockFiscalPeriodAction(_prev: PeriodActionState, formData: FormData): Promise<PeriodActionState> {
  const ctx = await requireAuthedContext();
  if (!canReopenAccountingPeriod(ctx)) return { error: "غير مصرح بقفل الفترات." };
  const periodId = text(formData.get("period_id"));
  const reason = text(formData.get("reason"));
  if (!periodId) return { error: "period_id مطلوب." };
  if (!reason) return { error: "سبب القفل مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_lock_period", { p: { tenant_id: ctx.profile.tenant_id, period_id: periodId, reason } });
  if (error) return { error: friendlyAccountingError(error.message) };
  const result = data as { status?: string };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "fiscal_period.lock", entityType: "fiscal_period", entityId: periodId, after: data, reason });
  revalidatePath("/app/accounting/periods");
  return { success: result?.status === "duplicate" ? "الفترة مقفلة بالفعل." : "تم قفل الفترة المالية.", result: data };
}

export async function reopenFiscalPeriodAction(_prev: PeriodActionState, formData: FormData): Promise<PeriodActionState> {
  const ctx = await requireAuthedContext();
  if (!canReopenAccountingPeriod(ctx)) return { error: "غير مصرح بإعادة فتح الفترات." };
  const periodId = text(formData.get("period_id"));
  const reason = text(formData.get("reason"));
  if (!periodId) return { error: "period_id مطلوب." };
  if (!reason) return { error: "سبب إعادة الفتح مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_reopen_period", { p: { tenant_id: ctx.profile.tenant_id, period_id: periodId, reason } });
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: "fiscal_period.reopen", entityType: "fiscal_period", entityId: periodId, after: data, reason });
  revalidatePath("/app/accounting/periods");
  revalidatePath("/app/accounting/journals");
  return { success: "تمت إعادة فتح الفترة المالية.", result: data };
}
