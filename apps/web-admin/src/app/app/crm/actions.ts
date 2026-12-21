"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageCrm, type AuthedContext } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { friendlyCrmError } from "./action-errors";

export type CrmActionState = { error?: string; success?: string; result?: unknown };

function text(v: FormDataEntryValue | null): string { return typeof v === "string" ? v.trim() : ""; }
function num(v: FormDataEntryValue | null, fallback = 0): number {
  const n = Number(text(v) || fallback);
  return Number.isFinite(n) ? n : fallback;
}
function nullText(v: FormDataEntryValue | null): string | null { return text(v) || null; }

async function audit(ctx: AuthedContext, action: string, entityType: string, entityId: string | null, after: unknown) {
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action, entityType, entityId, after });
}

function guard(ctx: AuthedContext): string | null {
  return canManageCrm(ctx) ? null : "غير مصرح بتعديل بيانات إدارة العملاء.";
}

export async function ensureDefaultPipelineAction(_prev: CrmActionState, _formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("crm_ensure_default_pipeline", { p: { tenant_id: ctx.profile.tenant_id } });
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.pipeline.ensure", "crm_pipeline", String(data ?? ""), data);
  revalidatePath("/app/crm");
  revalidatePath("/app/crm/leads");
  return { success: "تم تجهيز مسار المبيعات الافتراضي.", result: data };
}

export async function createContactAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const name = text(formData.get("name"));
  if (!name) return { error: "اسم جهة الاتصال مطلوب." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    name,
    phone: nullText(formData.get("phone")),
    email: nullText(formData.get("email")),
    company_name: nullText(formData.get("company_name")),
    type: text(formData.get("type")) || "lead",
    source: nullText(formData.get("source")),
    status: text(formData.get("status")) || "new",
    owner_user_id: nullText(formData.get("owner_user_id")),
    branch_id: nullText(formData.get("branch_id")),
    notes: nullText(formData.get("notes")),
    created_by: ctx.profile.id,
    updated_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_contacts").insert(payload).select("id,name,phone,type,status").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.contact.create", "crm_contact", data.id, data);
  revalidatePath("/app/crm/contacts");
  revalidatePath("/app/crm/leads");
  return { success: "تم إنشاء جهة الاتصال.", result: data };
}

export async function createLeadAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const contactId = text(formData.get("contact_id"));
  const pipelineId = text(formData.get("pipeline_id"));
  const stageId = text(formData.get("stage_id"));
  const title = text(formData.get("title"));
  if (!contactId || !pipelineId || !stageId || !title) return { error: "العميل والمسار والمرحلة والعنوان مطلوبة." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    contact_id: contactId,
    pipeline_id: pipelineId,
    stage_id: stageId,
    title,
    expected_value: num(formData.get("expected_value")),
    currency_code: text(formData.get("currency_code")) || "USD",
    owner_user_id: nullText(formData.get("owner_user_id")),
    next_follow_up_at: nullText(formData.get("next_follow_up_at")),
    created_by: ctx.profile.id,
    updated_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_leads").insert(payload).select("id,title,status,stage_id").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.lead.create", "crm_lead", data.id, data);
  if (payload.next_follow_up_at) {
    await supabase.from("crm_tasks").insert({
      tenant_id: ctx.profile.tenant_id, lead_id: data.id, title: `متابعة: ${title}`,
      due_at: payload.next_follow_up_at, assignee_user_id: payload.owner_user_id, created_by: ctx.profile.id,
    });
  }
  revalidatePath("/app/crm/leads");
  revalidatePath("/app/crm/tasks");
  return { success: "تم إنشاء العميل المحتمل.", result: data };
}

export async function moveLeadStageAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const leadId = text(formData.get("lead_id"));
  const stageId = text(formData.get("stage_id"));
  const status = text(formData.get("status")) || "open";
  const lostReason = nullText(formData.get("lost_reason"));
  if (!leadId || !stageId) return { error: "العميل والمرحلة مطلوبان." };
  if (status === "lost" && !lostReason) return { error: "أدخل سبب الخسارة." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("crm_move_lead_stage", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      lead_id: leadId,
      stage_id: stageId,
      status,
      note: nullText(formData.get("note")),
      next_follow_up_at: nullText(formData.get("next_follow_up_at")),
      lost_reason: lostReason,
    },
  });
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.lead.stage_changed", "crm_lead", leadId, data);
  revalidatePath("/app/crm/leads");
  revalidatePath("/app/crm/activities");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "العميل في هذه المرحلة بالفعل." : "تم نقل العميل إلى المرحلة الجديدة.", result: data };
}

export async function createTaskAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const title = text(formData.get("title"));
  if (!title) return { error: "عنوان المهمة مطلوب." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    title,
    description: nullText(formData.get("description")),
    contact_id: nullText(formData.get("contact_id")),
    lead_id: nullText(formData.get("lead_id")),
    project_id: nullText(formData.get("project_id")),
    assignee_user_id: nullText(formData.get("assignee_user_id")),
    due_at: nullText(formData.get("due_at")),
    priority: text(formData.get("priority")) || "medium",
    status: "todo",
    created_by: ctx.profile.id,
    updated_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_tasks").insert(payload).select("id,title,status,due_at").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.task.create", "crm_task", data.id, data);
  revalidatePath("/app/crm/tasks");
  if (payload.project_id) revalidatePath("/app/crm/projects");
  return { success: "تم إنشاء المهمة.", result: data };
}

export async function completeTaskAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const taskId = text(formData.get("task_id"));
  if (!taskId) return { error: "معرّف المهمة مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("crm_complete_task", { p: { tenant_id: ctx.profile.tenant_id, task_id: taskId } });
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.task.completed", "crm_task", taskId, data);
  revalidatePath("/app/crm/tasks");
  revalidatePath("/app/crm/activities");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "المهمة مكتملة بالفعل." : "تم إكمال المهمة.", result: data };
}

export async function createActivityAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const subject = text(formData.get("subject"));
  if (!subject) return { error: "عنوان النشاط مطلوب." };
  const type = text(formData.get("type")) || "note";
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    contact_id: nullText(formData.get("contact_id")),
    lead_id: nullText(formData.get("lead_id")),
    project_id: nullText(formData.get("project_id")),
    type,
    subject,
    body: nullText(formData.get("body")),
    due_at: nullText(formData.get("due_at")),
    owner_user_id: nullText(formData.get("owner_user_id")),
    created_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_activities").insert(payload).select("id,subject,type,due_at").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.activity.create", "crm_activity", data.id, data);
  revalidatePath("/app/crm/activities");
  if (type === "meeting") revalidatePath("/app/crm/appointments");
  return { success: "تم تسجيل النشاط.", result: data };
}

export async function createQuoteAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const quoteNo = text(formData.get("quote_no")) || `Q-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const lines: Array<{ variant_id: string | null; name_snapshot: string; qty: number; unit_price: number; discount: number; tax_amount: number; line_total: number }> = [];
  for (let i = 1; i <= 4; i += 1) {
    const name = text(formData.get(`line${i}_name`));
    const qty = num(formData.get(`line${i}_qty`));
    const price = num(formData.get(`line${i}_unit_price`));
    if (!name || qty <= 0) continue;
    const discount = num(formData.get(`line${i}_discount`));
    const tax = num(formData.get(`line${i}_tax_amount`));
    lines.push({ variant_id: nullText(formData.get(`line${i}_variant_id`)), name_snapshot: name, qty, unit_price: price, discount, tax_amount: tax, line_total: Math.max(0, qty * price - discount + tax) });
  }
  if (!lines.length) return { error: "أضف بندًا واحدًا على الأقل باسم وكمية صحيحة." };
  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.unit_price, 0);
  const discountTotal = lines.reduce((sum, l) => sum + l.discount, 0);
  const taxTotal = lines.reduce((sum, l) => sum + l.tax_amount, 0);
  const total = lines.reduce((sum, l) => sum + l.line_total, 0);
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    quote_no: quoteNo,
    contact_id: nullText(formData.get("contact_id")),
    lead_id: nullText(formData.get("lead_id")),
    currency_code: text(formData.get("currency_code")) || "USD",
    exchange_rate: num(formData.get("exchange_rate"), 1) || 1,
    subtotal, discount_total: discountTotal, tax_total: taxTotal, total,
    status: "draft",
    valid_until: nullText(formData.get("valid_until")),
    notes: nullText(formData.get("notes")),
    created_by: ctx.profile.id,
    updated_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_quotes").insert(payload).select("id,quote_no,total,status").single();
  if (error) return { error: friendlyCrmError(error.message) };
  const lineError = await supabase.from("crm_quote_lines").insert(lines.map((l) => ({ tenant_id: ctx.profile.tenant_id, quote_id: data.id, ...l })));
  if (lineError.error) return { error: friendlyCrmError(lineError.error.message) };
  await audit(ctx, "crm.quote.create", "crm_quote", data.id, { ...data, lines });
  revalidatePath("/app/crm/quotes");
  return { success: "تم إنشاء عرض السعر.", result: data };
}

export async function acceptQuoteAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const quoteId = text(formData.get("quote_id"));
  if (!quoteId) return { error: "معرّف العرض مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("crm_accept_quote", { p: { tenant_id: ctx.profile.tenant_id, quote_id: quoteId } });
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.quote.accepted", "crm_quote", quoteId, data);
  revalidatePath("/app/crm/quotes");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "العرض مقبول بالفعل." : "تم قبول عرض السعر.", result: data };
}

export async function convertQuoteToInvoiceAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const quoteId = text(formData.get("quote_id"));
  const branchId = text(formData.get("branch_id"));
  const warehouseId = text(formData.get("warehouse_id"));
  if (!quoteId || !branchId || !warehouseId) return { error: "اختر العرض والفرع والمستودع." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("crm_convert_quote_to_invoice", {
    p: { tenant_id: ctx.profile.tenant_id, quote_id: quoteId, branch_id: branchId, warehouse_id: warehouseId },
  });
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.quote.converted", "crm_quote", quoteId, data);
  revalidatePath("/app/crm/quotes");
  revalidatePath("/app/crm/activities");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "تم التحويل سابقًا؛ لم يُنشأ قيد جديد." : "تم إنشاء مسودة الفاتورة من العرض.", result: data };
}

export async function createAttachmentAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const entityType = text(formData.get("entity_type"));
  const entityId = text(formData.get("entity_id"));
  const fileUrl = text(formData.get("file_url"));
  if (!entityType || !entityId || !fileUrl) return { error: "الكيان ورابط الملف مطلوبان." };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_attachments").insert({
    tenant_id: ctx.profile.tenant_id,
    entity_type: entityType,
    entity_id: entityId,
    file_url: fileUrl,
    file_name: nullText(formData.get("file_name")),
    created_by: ctx.profile.id,
  }).select("id,entity_type,entity_id,file_name,file_url").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.attachment.create", "crm_attachment", data.id, data);
  revalidatePath("/app/crm/attachments");
  return { success: "تم حفظ المرفق.", result: data };
}

export async function createProjectAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const name = text(formData.get("name"));
  const code = text(formData.get("code"));
  if (!name || !code) return { error: "اسم المشروع ورمزه مطلوبان." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    name, code,
    customer_id: nullText(formData.get("customer_id")),
    status: text(formData.get("status")) || "planned",
    start_date: nullText(formData.get("start_date")),
    due_date: nullText(formData.get("due_date")),
    budget: num(formData.get("budget")),
    manager_user_id: nullText(formData.get("manager_user_id")),
    branch_id: nullText(formData.get("branch_id")),
    notes: nullText(formData.get("notes")),
    created_by: ctx.profile.id,
    updated_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_projects").insert(payload).select("id,name,code,status").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.project.create", "crm_project", data.id, data);
  revalidatePath("/app/crm/projects");
  return { success: "تم إنشاء المشروع.", result: data };
}

export async function addProjectMemberAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const projectId = text(formData.get("project_id"));
  const userId = text(formData.get("user_id"));
  if (!projectId || !userId) return { error: "اختر المشروع والمستخدم." };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_project_members").insert({ tenant_id: ctx.profile.tenant_id, project_id: projectId, user_id: userId, role: nullText(formData.get("role")) }).select("id,project_id,user_id,role").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.project.member_added", "crm_project", projectId, data);
  revalidatePath("/app/crm/projects");
  return { success: "تمت إضافة عضو الفريق.", result: data };
}

export async function addProjectNoteAction(_prev: CrmActionState, formData: FormData): Promise<CrmActionState> {
  const ctx = await requireAuthedContext();
  const denied = guard(ctx); if (denied) return { error: denied };
  const projectId = text(formData.get("project_id"));
  const note = text(formData.get("note"));
  if (!projectId || !note) return { error: "المشروع والملاحظة مطلوبان." };
  const supabase = createClient();
  const { data, error } = await supabase.from("crm_project_notes").insert({ tenant_id: ctx.profile.tenant_id, project_id: projectId, note, created_by: ctx.profile.id }).select("id,project_id,note,created_at").single();
  if (error) return { error: friendlyCrmError(error.message) };
  await audit(ctx, "crm.project.note_added", "crm_project", projectId, data);
  revalidatePath("/app/crm/projects");
  return { success: "تمت إضافة الملاحظة.", result: data };
}
