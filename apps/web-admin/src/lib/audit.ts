import { createClient } from "@/lib/supabase/server";

export async function writeAuditLog(input: {
  tenantId: string;
  branchId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}) {
  const supabase = createClient();
  await supabase.from("audit_logs").insert({
    tenant_id: input.tenantId,
    branch_id: input.branchId ?? null,
    actor_user_id: input.actorUserId ?? null,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    before_json: input.before ?? null,
    after_json: input.after ?? null,
    reason: input.reason ?? null
  });
}
