"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageHr, canApproveHr, canManagePayroll, type AuthedContext } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { friendlyHrError } from "./action-errors";

export type HrActionState = { error?: string; success?: string; result?: unknown };

function text(v: FormDataEntryValue | null): string { return typeof v === "string" ? v.trim() : ""; }
function num(v: FormDataEntryValue | null, fallback = 0): number {
  const n = Number(text(v) || fallback);
  return Number.isFinite(n) ? n : fallback;
}
function nullText(v: FormDataEntryValue | null): string | null { return text(v) || null; }
function dateText(v: FormDataEntryValue | null, fallback = ""): string { return text(v) || fallback; }

async function audit(ctx: AuthedContext, action: string, entityType: string, entityId: string | null, after: unknown) {
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action, entityType, entityId, after });
}

function manageGuard(ctx: AuthedContext): string | null {
  return canManageHr(ctx) ? null : "غير مصرح بتعديل بيانات الموارد البشرية.";
}
function approveGuard(ctx: AuthedContext): string | null {
  return canApproveHr(ctx) ? null : "غير مصرح باعتماد إجراءات الموارد البشرية.";
}
function payrollGuard(ctx: AuthedContext): string | null {
  return canManagePayroll(ctx) ? null : "غير مصرح بإدارة مسير الرواتب.";
}

function workingDays(v: FormDataEntryValue | null): number[] {
  const raw = text(v) || "1,2,3,4,5";
  const days = raw.split(/[،,\s]+/).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 1 && x <= 7);
  return days.length ? days : [1, 2, 3, 4, 5];
}

function inclusiveDays(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

export async function ensureDefaultLeaveTypesAction(_prev: HrActionState, _formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_ensure_default_leave_types", { p: { tenant_id: ctx.profile.tenant_id } });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.leave_type.ensure", "hr_leave_type", null, data);
  revalidatePath("/app/hr/leaves");
  revalidatePath("/app/hr");
  return { success: "تم تجهيز أنواع الإجازات الافتراضية.", result: data };
}

export async function createEmployeeAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeCode = text(formData.get("employee_code"));
  const fullName = text(formData.get("full_name"));
  if (!employeeCode || !fullName) return { error: "رمز الموظف واسمه مطلوبان." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    employee_code: employeeCode,
    full_name: fullName,
    user_id: nullText(formData.get("user_id")),
    branch_id: nullText(formData.get("branch_id")),
    phone: nullText(formData.get("phone")),
    email: nullText(formData.get("email")),
    job_title: nullText(formData.get("job_title")),
    hire_date: dateText(formData.get("hire_date"), new Date().toISOString().slice(0, 10)),
    status: text(formData.get("status")) || "active",
    base_salary: num(formData.get("base_salary")),
    currency_code: text(formData.get("currency_code")) || "USD",
    notes: nullText(formData.get("notes")),
    created_by: ctx.profile.id,
    updated_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_employees").insert(payload).select("id,employee_code,full_name,status").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.employee.create", "hr_employee", data.id, data);
  revalidatePath("/app/hr/employees");
  revalidatePath("/app/hr");
  return { success: "تمت إضافة الموظف.", result: data };
}

export async function createContractAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeId = text(formData.get("employee_id"));
  if (!employeeId) return { error: "اختر الموظف." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    employee_id: employeeId,
    contract_type: text(formData.get("contract_type")) || "permanent",
    start_date: dateText(formData.get("start_date"), new Date().toISOString().slice(0, 10)),
    end_date: nullText(formData.get("end_date")),
    salary_amount: num(formData.get("salary_amount")),
    status: "active",
    created_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_employment_contracts").insert(payload).select("id,employee_id,contract_type,start_date").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.contract.create", "hr_contract", data.id, data);
  revalidatePath("/app/hr/employees");
  return { success: "تم حفظ العقد.", result: data };
}

export async function createShiftAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const name = text(formData.get("name"));
  const startTime = text(formData.get("start_time"));
  const endTime = text(formData.get("end_time"));
  if (!name || !startTime || !endTime) return { error: "الاسم ووقت البداية والنهاية مطلوبة." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    name,
    branch_id: nullText(formData.get("branch_id")),
    start_time: startTime,
    end_time: endTime,
    break_minutes: num(formData.get("break_minutes")),
    grace_minutes: num(formData.get("grace_minutes")),
    working_days_json: workingDays(formData.get("working_days")),
    is_active: true,
    created_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_work_shifts").insert(payload).select("id,name,start_time,end_time").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.shift.create", "hr_shift", data.id, data);
  revalidatePath("/app/hr/shifts");
  return { success: "تم إنشاء الوردية.", result: data };
}

export async function assignScheduleAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeId = text(formData.get("employee_id"));
  const shiftId = text(formData.get("shift_id"));
  const effectiveFrom = dateText(formData.get("effective_from"), new Date().toISOString().slice(0, 10));
  if (!employeeId || !shiftId) return { error: "اختر الموظف والوردية." };
  const payload = {
    tenant_id: ctx.profile.tenant_id,
    employee_id: employeeId,
    shift_id: shiftId,
    effective_from: effectiveFrom,
    effective_to: nullText(formData.get("effective_to")),
    created_by: ctx.profile.id,
  };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_employee_schedules").insert(payload).select("id,employee_id,shift_id,effective_from").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.schedule.assign", "hr_schedule", data.id, data);
  revalidatePath("/app/hr/shifts");
  return { success: "تم تعيين الوردية.", result: data };
}

export async function checkInAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeId = text(formData.get("employee_id"));
  if (!employeeId) return { error: "اختر الموظف." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_attendance_check_in", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      employee_id: employeeId,
      branch_id: nullText(formData.get("branch_id")),
      work_date: nullText(formData.get("work_date")),
      method: text(formData.get("method")) || "manual",
      device_id: nullText(formData.get("device_id")),
      source_ref: nullText(formData.get("source_ref")),
      note: nullText(formData.get("note")),
    },
  });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.attendance.check_in", "hr_attendance", String((data as { log?: { id?: string } })?.log?.id ?? employeeId), data);
  revalidatePath("/app/hr/attendance");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "الموظف مسجّل حضورًا بالفعل لهذا اليوم." : "تم تسجيل الحضور.", result: data };
}

export async function checkOutAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeId = text(formData.get("employee_id"));
  if (!employeeId) return { error: "اختر الموظف." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_attendance_check_out", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      employee_id: employeeId,
      work_date: nullText(formData.get("work_date")),
      note: nullText(formData.get("note")),
    },
  });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.attendance.check_out", "hr_attendance", String((data as { log?: { id?: string } })?.log?.id ?? employeeId), data);
  revalidatePath("/app/hr/attendance");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "تم تسجيل الانصراف سابقًا." : "تم تسجيل الانصراف.", result: data };
}

export async function createLeaveRequestAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeId = text(formData.get("employee_id"));
  const leaveTypeId = text(formData.get("leave_type_id"));
  const startDate = dateText(formData.get("start_date"));
  const endDate = dateText(formData.get("end_date"));
  if (!employeeId || !leaveTypeId || !startDate || !endDate) return { error: "الموظف والنوع والفترة مطلوبة." };
  const daysCount = inclusiveDays(startDate, endDate);
  if (daysCount <= 0) return { error: "تاريخ النهاية يجب ألا يسبق تاريخ البداية." };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_leave_requests").insert({
    tenant_id: ctx.profile.tenant_id,
    employee_id: employeeId,
    leave_type_id: leaveTypeId,
    start_date: startDate,
    end_date: endDate,
    days_count: daysCount,
    reason: nullText(formData.get("reason")),
    status: "pending",
    created_by: ctx.profile.id,
    updated_by: ctx.profile.id,
  }).select("id,employee_id,start_date,end_date,days_count,status").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.leave.create", "hr_leave", data.id, data);
  revalidatePath("/app/hr/leaves");
  return { success: "تم إنشاء طلب الإجازة.", result: data };
}

export async function approveLeaveAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = approveGuard(ctx); if (denied) return { error: denied };
  const requestId = text(formData.get("request_id"));
  if (!requestId) return { error: "معرّف طلب الإجازة مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_approve_leave", { p: { tenant_id: ctx.profile.tenant_id, request_id: requestId } });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.leave.approved", "hr_leave", requestId, data);
  revalidatePath("/app/hr/leaves");
  revalidatePath("/app/hr/attendance");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "الإجازة معتمدة بالفعل." : "تم اعتماد الإجازة.", result: data };
}

export async function rejectLeaveAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = approveGuard(ctx); if (denied) return { error: denied };
  const requestId = text(formData.get("request_id"));
  const reason = text(formData.get("reason"));
  if (!requestId) return { error: "معرّف طلب الإجازة مطلوب." };
  if (!reason) return { error: "أدخل سبب الرفض." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_reject_leave", { p: { tenant_id: ctx.profile.tenant_id, request_id: requestId, reason } });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.leave.rejected", "hr_leave", requestId, data);
  revalidatePath("/app/hr/leaves");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "الإجازة مرفوضة بالفعل." : "تم رفض الإجازة.", result: data };
}

export async function createAdvanceAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeId = text(formData.get("employee_id"));
  const amount = num(formData.get("amount"));
  if (!employeeId || amount <= 0) return { error: "اختر الموظف وأدخل مبلغًا صحيحًا." };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_employee_advances").insert({
    tenant_id: ctx.profile.tenant_id,
    employee_id: employeeId,
    amount,
    currency_code: text(formData.get("currency_code")) || "USD",
    advance_date: dateText(formData.get("advance_date"), new Date().toISOString().slice(0, 10)),
    status: "active",
    note: nullText(formData.get("note")),
    created_by: ctx.profile.id,
  }).select("id,employee_id,amount,advance_date,status").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.advance.create", "hr_advance", data.id, data);
  revalidatePath("/app/hr/advances");
  return { success: "تم تسجيل السلفة.", result: data };
}

export async function settleAdvanceAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const advanceId = text(formData.get("advance_id"));
  if (!advanceId) return { error: "معرّف السلفة مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_employee_advances")
    .update({ status: "settled", updated_at: new Date().toISOString() })
    .eq("tenant_id", ctx.profile.tenant_id).eq("id", advanceId).eq("status", "active")
    .select("id,status,amount").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.advance.settled", "hr_advance", advanceId, data);
  revalidatePath("/app/hr/advances");
  return { success: "تم تسديد السلفة.", result: data };
}

export async function addDocumentAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = manageGuard(ctx); if (denied) return { error: denied };
  const employeeId = text(formData.get("employee_id"));
  const docType = text(formData.get("doc_type"));
  const fileUrl = text(formData.get("file_url"));
  if (!employeeId || !docType || !fileUrl) return { error: "الموظف ونوع المستند ورابط الملف مطلوبة." };
  const supabase = createClient();
  const { data, error } = await supabase.from("hr_documents").insert({
    tenant_id: ctx.profile.tenant_id,
    employee_id: employeeId,
    doc_type: docType,
    file_name: nullText(formData.get("file_name")),
    file_url: fileUrl,
    expires_at: nullText(formData.get("expires_at")),
    created_by: ctx.profile.id,
  }).select("id,employee_id,doc_type,file_name,file_url").single();
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.document.create", "hr_document", data.id, data);
  revalidatePath("/app/hr/documents");
  return { success: "تم حفظ المستند.", result: data };
}

export async function generatePayrollAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = payrollGuard(ctx); if (denied) return { error: denied };
  const periodMonth = dateText(formData.get("period_month"));
  if (!periodMonth) return { error: "اختر شهر المسير." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_generate_payroll", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      period_month: periodMonth,
      branch_id: nullText(formData.get("branch_id")),
      currency_code: text(formData.get("currency_code")) || "USD",
      notes: nullText(formData.get("notes")),
    },
  });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.payroll.generate", "hr_payroll_run", String((data as { run?: { id?: string } })?.run?.id ?? ""), data);
  revalidatePath("/app/hr/payroll");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "المسير موجود بالفعل لهذا الشهر؛ لم يُنشأ مسير جديد." : "تم إنشاء مسير الرواتب.", result: data };
}

export async function approvePayrollAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = payrollGuard(ctx); if (denied) return { error: denied };
  const runId = text(formData.get("run_id"));
  if (!runId) return { error: "معرّف المسير مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_approve_payroll", { p: { tenant_id: ctx.profile.tenant_id, run_id: runId } });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.payroll.approved", "hr_payroll_run", runId, data);
  revalidatePath("/app/hr/payroll");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "المسير معتمد بالفعل." : "تم اعتماد مسير الرواتب.", result: data };
}

export async function postPayrollAction(_prev: HrActionState, formData: FormData): Promise<HrActionState> {
  const ctx = await requireAuthedContext();
  const denied = payrollGuard(ctx); if (denied) return { error: denied };
  const runId = text(formData.get("run_id"));
  if (!runId) return { error: "معرّف المسير مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.rpc("hr_post_payroll", { p: { tenant_id: ctx.profile.tenant_id, run_id: runId } });
  if (error) return { error: friendlyHrError(error.message) };
  await audit(ctx, "hr.payroll.posted", "hr_payroll_run", runId, data);
  revalidatePath("/app/hr/payroll");
  revalidatePath("/app/hr/event-inbox");
  const result = data as { status?: string };
  return { success: result?.status === "duplicate" ? "تم ترحيل المسير سابقًا؛ لم يُنشأ حدث جديد." : "تم ترحيل المسير وتسجيل حدث الرواتب.", result: data };
}
