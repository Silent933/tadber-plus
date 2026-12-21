import { createClient } from "@/lib/supabase/server";

export type Option = { id: string; label: string };

type NamedRow = { id: string; name?: string; full_name?: string; employee_code?: string; period_month?: string };

export type HrOptions = {
  users: Option[];
  branches: Option[];
  employees: Option[];
  shifts: Option[];
  leaveTypes: Option[];
  payrollRuns: Option[];
};

function options(rows: NamedRow[] | null): Option[] {
  return (rows ?? []).map((r) => ({
    id: String(r.id),
    label: String(r.full_name || r.name || (r.employee_code ? `${r.employee_code}` : r.id)),
  }));
}

export async function getHrOptions(tenantId: string): Promise<HrOptions> {
  const supabase = createClient();
  const [users, branches, employees, shifts, leaveTypes, payrollRuns] = await Promise.all([
    supabase.from("users").select("id,full_name").eq("tenant_id", tenantId).order("full_name").limit(500),
    supabase.from("branches").select("id,name").eq("tenant_id", tenantId).order("name").limit(500),
    supabase.from("hr_employees").select("id,full_name,employee_code").eq("tenant_id", tenantId).order("employee_code").limit(500),
    supabase.from("hr_work_shifts").select("id,name").eq("tenant_id", tenantId).order("name").limit(500),
    supabase.from("hr_leave_types").select("id,name").eq("tenant_id", tenantId).order("name").limit(500),
    supabase.from("hr_payroll_runs").select("id,period_month").eq("tenant_id", tenantId).order("period_month", { ascending: false }).limit(500),
  ]);
  return {
    users: options(users.data as NamedRow[] | null),
    branches: options(branches.data as NamedRow[] | null),
    employees: options(employees.data as NamedRow[] | null),
    shifts: options(shifts.data as NamedRow[] | null),
    leaveTypes: options(leaveTypes.data as NamedRow[] | null),
    payrollRuns: ((payrollRuns.data ?? []) as Array<{ id: string; period_month: string }>).map((r) => ({ id: String(r.id), label: String(r.period_month).slice(0, 7) })),
  };
}
