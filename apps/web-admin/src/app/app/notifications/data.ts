import { createClient } from "@/lib/supabase/server";

export type Option = { id: string; label: string };

export type NotificationsOptions = {
  templates: Option[];
  providers: Option[];
};

export async function getNotificationsOptions(tenantId: string): Promise<NotificationsOptions> {
  const supabase = createClient();
  const [templates, providers] = await Promise.all([
    supabase.from("notifications_templates").select("id,name,channel").eq("tenant_id", tenantId).order("name").limit(300),
    supabase.from("notifications_providers").select("id,name,channel").eq("tenant_id", tenantId).order("name").limit(300),
  ]);
  return {
    templates: (templates.data ?? []).map((r: any) => ({ id: String(r.id), label: `${r.name} (${r.channel})` })),
    providers: (providers.data ?? []).map((r: any) => ({ id: String(r.id), label: `${r.name} (${r.channel})` })),
  };
}
