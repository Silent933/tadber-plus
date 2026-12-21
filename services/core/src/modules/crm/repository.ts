import type { AppEnv } from "../../config/env.ts";
import { restInsert, restPatch, restRpc, restSelect } from "../../db/supabase-rest.ts";

type CrmTable =
  | "crm_pipelines"
  | "crm_pipeline_stages"
  | "crm_contacts"
  | "crm_leads"
  | "crm_activities"
  | "crm_tasks"
  | "crm_quotes"
  | "crm_quote_lines"
  | "crm_projects"
  | "crm_project_members"
  | "crm_project_notes"
  | "crm_attachments"
  | "crm_event_inbox";

const SELECTS: Record<CrmTable, string> = {
  crm_pipelines: "id,tenant_id,name,is_default,created_at,updated_at",
  crm_pipeline_stages: "id,tenant_id,pipeline_id,name,order_no,is_closed,created_at,updated_at",
  crm_contacts: "id,tenant_id,core_customer_id,name,phone,email,company_name,type,source,status,owner_user_id,branch_id,notes,converted_at,created_at,updated_at",
  crm_leads: "id,tenant_id,contact_id,pipeline_id,stage_id,title,expected_value,currency_code,status,lost_reason,next_follow_up_at,owner_user_id,created_at,updated_at",
  crm_activities: "id,tenant_id,contact_id,lead_id,project_id,type,subject,body,due_at,done_at,owner_user_id,outcome,created_at,updated_at",
  crm_tasks: "id,tenant_id,project_id,lead_id,contact_id,title,description,assignee_user_id,due_at,priority,status,completed_at,created_at,updated_at",
  crm_quotes: "id,tenant_id,quote_no,contact_id,lead_id,currency_code,exchange_rate,subtotal,discount_total,tax_total,total,status,valid_until,invoice_id,notes,created_at,updated_at",
  crm_quote_lines: "id,tenant_id,quote_id,variant_id,name_snapshot,qty,unit_price,discount,tax_amount,line_total,created_at",
  crm_projects: "id,tenant_id,customer_id,name,code,status,start_date,due_date,budget,manager_user_id,branch_id,notes,created_at,updated_at",
  crm_project_members: "id,tenant_id,project_id,user_id,role,created_at",
  crm_project_notes: "id,tenant_id,project_id,note,created_by,created_at",
  crm_attachments: "id,tenant_id,entity_type,entity_id,file_url,file_name,created_at",
  crm_event_inbox: "id,tenant_id,event_id,event_type,status,error,processed_at,created_at",
};

const ORDERS: Partial<Record<CrmTable, string>> = {
  crm_pipelines: "name.asc",
  crm_pipeline_stages: "order_no.asc",
  crm_contacts: "created_at.desc",
  crm_leads: "created_at.desc",
  crm_activities: "due_at.desc.nullslast,created_at.desc",
  crm_tasks: "due_at.asc.nullslast,created_at.desc",
  crm_quotes: "created_at.desc",
  crm_quote_lines: "created_at.asc",
  crm_projects: "created_at.desc",
  crm_project_members: "created_at.desc",
  crm_project_notes: "created_at.desc",
  crm_attachments: "created_at.desc",
  crm_event_inbox: "created_at.desc",
};

export type CrmListQuery = {
  limit: number;
  offset: number;
  q?: string;
  status?: string;
  type?: string;
  contact_id?: string;
  lead_id?: string;
  project_id?: string;
  assignee_user_id?: string;
  owner_user_id?: string;
  pipeline_id?: string;
  stage_id?: string;
};

function pageMeta(total: number | null, limit: number, offset: number) {
  return { total, limit, offset, next_offset: total !== null && offset + limit < total ? offset + limit : null };
}

export async function listCrm<T = unknown>(env: AppEnv, token: string, table: CrmTable, tenantId: string, q: CrmListQuery) {
  const params: Record<string, string | number | boolean | undefined> = {
    select: SELECTS[table],
    tenant_id: "eq." + tenantId,
    order: ORDERS[table] ?? "created_at.desc",
    limit: q.limit,
    offset: q.offset,
  };
  if (q.status) params.status = "eq." + q.status;
  if (q.type) params.type = "eq." + q.type;
  if (q.contact_id) params.contact_id = "eq." + q.contact_id;
  if (q.lead_id) params.lead_id = "eq." + q.lead_id;
  if (q.project_id) params.project_id = "eq." + q.project_id;
  if (q.assignee_user_id) params.assignee_user_id = "eq." + q.assignee_user_id;
  if (q.owner_user_id) params.owner_user_id = "eq." + q.owner_user_id;
  if (q.pipeline_id) params.pipeline_id = "eq." + q.pipeline_id;
  if (q.stage_id) params.stage_id = "eq." + q.stage_id;
  if (q.q) {
    if (table === "crm_contacts") params.or = `(name.ilike.*${q.q}*,phone.ilike.*${q.q}*,company_name.ilike.*${q.q}*)`;
    else if (table === "crm_leads") params.or = `(title.ilike.*${q.q}*)`;
    else if (table === "crm_tasks" || table === "crm_activities") params.or = `(title.ilike.*${q.q}*,subject.ilike.*${q.q}*)`;
    else if (table === "crm_projects") params.or = `(name.ilike.*${q.q}*,code.ilike.*${q.q}*)`;
    else if (table === "crm_quotes") params.or = `(quote_no.ilike.*${q.q}*)`;
  }
  const result = await restSelect<T>(env, token, table, params);
  return { rows: result.rows, meta: pageMeta(result.total, q.limit, q.offset) };
}

export async function createCrm<T = unknown>(env: AppEnv, token: string, table: CrmTable, payload: Record<string, unknown>) {
  const rows = await restInsert<T>(env, token, table, payload);
  return rows[0] ?? null;
}

export async function patchCrm<T = unknown>(env: AppEnv, token: string, table: CrmTable, tenantId: string, id: string, payload: Record<string, unknown>) {
  const rows = await restPatch<T>(env, token, table, { tenant_id: "eq." + tenantId, id: "eq." + id }, payload);
  return rows[0] ?? null;
}

export async function callCrmRpc<T = unknown>(env: AppEnv, token: string, fn: "crm_ensure_default_pipeline" | "crm_move_lead_stage" | "crm_complete_task" | "crm_accept_quote" | "crm_convert_quote_to_invoice", payload: Record<string, unknown>) {
  return restRpc<T>(env, token, fn, { p: payload });
}
