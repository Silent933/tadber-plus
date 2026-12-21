import { createClient } from "@/lib/supabase/server";

export type Option = { id: string; label: string };

type NamedRow = { id: string; name: string; full_name?: string; name_ar?: string | null; name_en?: string | null; sku?: string | null };

export type CrmOptions = {
  users: Option[];
  branches: Option[];
  warehouses: Option[];
  contacts: Option[];
  leads: Option[];
  quotes: Option[];
  projects: Option[];
  pipelines: Option[];
  stages: Option[];
  variants: Option[];
};

function options(rows: NamedRow[] | null): Option[] {
  return (rows ?? []).map((r) => ({
    id: String(r.id),
    label: String(r.full_name || r.name || r.name_ar || r.name_en || r.sku || r.id),
  }));
}

export async function getCrmOptions(tenantId: string): Promise<CrmOptions> {
  const supabase = createClient();
  const [users, branches, warehouses, contacts, leads, quotes, projects, pipelines, stages, variants] = await Promise.all([
    supabase.from("users").select("id,full_name").eq("tenant_id", tenantId).order("full_name").limit(500),
    supabase.from("branches").select("id,name").eq("tenant_id", tenantId).order("name").limit(500),
    supabase.from("warehouses").select("id,name_ar,name_en,code").eq("tenant_id", tenantId).order("name_ar").limit(500),
    supabase.from("crm_contacts").select("id,name").eq("tenant_id", tenantId).order("name").limit(500),
    supabase.from("crm_leads").select("id,title").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(500),
    supabase.from("crm_quotes").select("id,quote_no").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(500),
    supabase.from("crm_projects").select("id,name").eq("tenant_id", tenantId).order("name").limit(500),
    supabase.from("crm_pipelines").select("id,name").eq("tenant_id", tenantId).order("name").limit(100),
    supabase.from("crm_pipeline_stages").select("id,name").eq("tenant_id", tenantId).order("order_no").limit(100),
    supabase.from("product_variants").select("id,name_ar,name_en,sku").eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(500),
  ]);
  return {
    users: options(users.data as NamedRow[] | null),
    branches: options(branches.data as NamedRow[] | null),
    warehouses: options(warehouses.data as NamedRow[] | null),
    contacts: options(contacts.data as NamedRow[] | null),
    leads: ((leads.data ?? []) as Array<{ id: string; title: string }>).map((r) => ({ id: String(r.id), label: r.title })),
    quotes: ((quotes.data ?? []) as Array<{ id: string; quote_no: string | null }>).map((r) => ({ id: String(r.id), label: r.quote_no || String(r.id).slice(0, 8) })),
    projects: options(projects.data as NamedRow[] | null),
    pipelines: options(pipelines.data as NamedRow[] | null),
    stages: options(stages.data as NamedRow[] | null),
    variants: options(variants.data as NamedRow[] | null),
  };
}
