import { createServiceRoleClient } from "@/lib/supabase/service";
import { createHash } from "node:crypto";

export type SystemEventInput = {
  tenantId: string;
  eventType: string;
  source: string;
  sourceId: string;
  payload: Record<string, unknown>;
};

export function deterministicUuid(seed: string): string {
  const hex = createHash("md5").update(seed).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export async function enqueueSystemNotificationEvent(input: SystemEventInput): Promise<void> {
  const service = createServiceRoleClient();
  if (!service) return; // no service role configured; skip silently (cron/manual pull can still process)
  const eventId = deterministicUuid(`${input.source}:${input.tenantId}:${input.eventType}:${input.sourceId}`);
  try {
    await service.rpc("notifications_enqueue_system_event", {
      p: {
        tenant_id: input.tenantId,
        event_id: eventId,
        event_type: input.eventType,
        source: input.source,
        source_id: input.sourceId,
        payload_json: input.payload,
      },
    });
  } catch {
    // Best-effort: do not block business action.
  }
}
