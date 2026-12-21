import type { AppEnv } from "../../config/env.ts";
import { restInsert, restPatch, restRpc, restSelect } from "../../db/supabase-rest.ts";

export type HrTable =
  | "hr_employees"
  | "hr_employment_contracts"
  | "hr_work_shifts"
  | "hr_employee_schedules"
  | "hr_attendance_logs"
  | "hr_attendance_days"
  | "hr_leave_types"
  | "hr_leave_requests"
  | "hr_employee_advances"
  | "hr_documents"
  | "hr_attendance_devices"
  | "hr_payroll_runs"
  | "hr_payroll_items"
  | "hr_event_inbox";

const SELECTS: Record<HrTable, string> = {
  hr_employees: "id,tenant_id,user_id,branch_id,employee_code,full_name,phone,email,job_title,hire_date,status,base_salary,currency_code,notes,created_at,updated_at",
  hr_employment_contracts: "id,tenant_id,employee_id,contract_type,start_date,end_date,salary_amount,allowances_json,deductions_json,status,created_at,updated_at",
  hr_work_shifts: "id,tenant_id,branch_id,name,start_time,end_time,break_minutes,grace_minutes,working_days_json,is_active,created_at,updated_at",
  hr_employee_schedules: "id,tenant_id,employee_id,shift_id,effective_from,effective_to,created_at",
  hr_attendance_logs: "id,tenant_id,employee_id,branch_id,work_date,clock_in_at,clock_out_at,method,device_id,source_ref,status,note,created_at",
  hr_attendance_days: "id,tenant_id,employee_id,work_date,scheduled_minutes,worked_minutes,late_minutes,overtime_minutes,status,created_at,updated_at",
  hr_leave_types: "id,tenant_id,name,code,is_paid,annual_quota,is_active,created_at,updated_at",
  hr_leave_requests: "id,tenant_id,employee_id,leave_type_id,start_date,end_date,days_count,reason,status,approved_by,approved_at,created_at,updated_at",
  hr_employee_advances: "id,tenant_id,employee_id,amount,currency_code,advance_date,status,note,created_at,updated_at",
  hr_documents: "id,tenant_id,employee_id,doc_type,file_name,file_url,expires_at,created_at",
  hr_attendance_devices: "id,tenant_id,branch_id,name,type,provider,config_ref,is_active,created_at,updated_at",
  hr_payroll_runs: "id,tenant_id,period_month,branch_id,status,currency_code,total_gross,total_allowances,total_overtime,total_deductions,total_advances,total_net,notes,approved_by,approved_at,posted_at,event_id,created_at,updated_at",
  hr_payroll_items: "id,tenant_id,payroll_run_id,employee_id,basic_salary,allowances_total,overtime_total,deductions_total,advances_total,net_salary,notes_json,created_at,updated_at",
  hr_event_inbox: "id,tenant_id,event_id,event_type,payload_json,status,error,processed_at,created_at",
};

const ORDERS: Partial<Record<HrTable, string>> = {
  hr_employees: "employee_code.asc",
  hr_employment_contracts: "start_date.desc,created_at.desc",
  hr_work_shifts: "name.asc",
  hr_employee_schedules: "effective_from.desc",
  hr_attendance_logs: "clock_in_at.desc",
  hr_attendance_days: "work_date.desc",
  hr_leave_types: "name.asc",
  hr_leave_requests: "start_date.desc,created_at.desc",
  hr_employee_advances: "advance_date.desc",
  hr_documents: "created_at.desc",
  hr_attendance_devices: "name.asc",
  hr_payroll_runs: "period_month.desc,created_at.desc",
  hr_payroll_items: "employee_id.asc",
  hr_event_inbox: "created_at.desc",
};

export type HrListQuery = {
  limit: number;
  offset: number;
  q?: string;
  status?: string;
  type?: string;
  employee_id?: string;
  branch_id?: string;
  leave_type_id?: string;
  payroll_run_id?: string;
  work_date?: string;
  method?: string;
};

function pageMeta(total: number | null, limit: number, offset: number) {
  return { total, limit, offset, next_offset: total !== null && offset + limit < total ? offset + limit : null };
}

export async function listHr<T = unknown>(env: AppEnv, token: string, table: HrTable, tenantId: string, q: HrListQuery) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: SELECTS[table],
    tenant_id: "eq." + tenantId,
    order: ORDERS[table] ?? "created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.status) params.status = "eq." + q.status;
  if (q.type) params.type = "eq." + q.type;
  if (q.employee_id) params.employee_id = "eq." + q.employee_id;
  if (q.branch_id) params.branch_id = "eq." + q.branch_id;
  if (q.leave_type_id) params.leave_type_id = "eq." + q.leave_type_id;
  if (q.payroll_run_id) params.payroll_run_id = "eq." + q.payroll_run_id;
  if (q.work_date) params.work_date = "eq." + q.work_date;
  if (q.method) params.method = "eq." + q.method;
  if (q.q) {
    if (table === "hr_employees") params.or = `(full_name.ilike.*${q.q}*,employee_code.ilike.*${q.q}*,phone.ilike.*${q.q}*)`;
    else if (table === "hr_work_shifts" || table === "hr_leave_types" || table === "hr_attendance_devices") params.or = `(name.ilike.*${q.q}*)`;
  }
  const result = await restSelect<T>(env, token, table, params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export async function createHr<T = unknown>(env: AppEnv, token: string, table: HrTable, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, table, payload);
  return rows[0] ?? null;
}

export async function patchHr<T = unknown>(env: AppEnv, token: string, table: HrTable, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, table, { tenant_id: "eq." + tenantId, id: "eq." + id }, payload);
  return rows[0] ?? null;
}

export type HrRpcName =
  | "hr_ensure_default_leave_types"
  | "hr_attendance_check_in"
  | "hr_attendance_check_out"
  | "hr_request_leave"
  | "hr_approve_leave"
  | "hr_reject_leave"
  | "hr_generate_payroll"
  | "hr_approve_payroll"
  | "hr_post_payroll";

export async function callHrRpc<T = unknown>(env: AppEnv, token: string, fn: HrRpcName, payload: Record<string, unknown>) {
  return restRpc<T>(env, token, fn, { p: payload });
}
