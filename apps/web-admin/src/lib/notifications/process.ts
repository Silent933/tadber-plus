import type { SupabaseClient } from "@supabase/supabase-js";
import { sendNotification, type NotificationChannel, type ProviderType } from "@/lib/notifications/providers";

type ClaimedJob = {
  id: string;
  channel: NotificationChannel;
  provider_id: string | null;
  recipient: string | null;
  payload_json: { message?: string; subject?: string } & Record<string, unknown>;
};

export async function processPendingNotifications(
  supabase: SupabaseClient,
  tenantId: string,
  limit: number,
): Promise<{ claimed: number; sent: number; failed: number; errors: string[] }> {
  const { data, error } = await supabase.rpc("notifications_claim_pending", { p: { tenant_id: tenantId, limit } });
  if (error) return { claimed: 0, sent: 0, failed: 0, errors: [error.message] };
  const jobs = ((data as { jobs?: ClaimedJob[] } | null)?.jobs ?? []) as ClaimedJob[];
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const job of jobs) {
    let providerType: ProviderType = "stub";
    if (job.provider_id) {
      const { data: provider, error: pErr } = await supabase
        .from("notifications_providers")
        .select("provider_type,is_active")
        .eq("tenant_id", tenantId)
        .eq("id", job.provider_id)
        .maybeSingle();
      if (pErr || !provider || !provider.is_active) {
        await supabase.rpc("notifications_mark_job_result", {
          p: { tenant_id: tenantId, job_id: job.id, status: "failed", error: "Provider missing or inactive" },
        });
        failed += 1;
        continue;
      }
      providerType = provider.provider_type as ProviderType;
    } else if (job.channel !== "in_app") {
      await supabase.rpc("notifications_mark_job_result", {
        p: { tenant_id: tenantId, job_id: job.id, status: "failed", error: "No provider configured for channel" },
      });
      failed += 1;
      continue;
    }

    const delivery = await sendNotification({
      jobId: job.id,
      channel: job.channel,
      providerType: job.channel === "in_app" ? "in_app" : providerType,
      recipient: job.recipient,
      message: job.payload_json?.message ?? "",
      subject: job.payload_json?.subject ?? null,
    });
    const { error: resultError } = await supabase.rpc("notifications_mark_job_result", {
      p: {
        tenant_id: tenantId,
        job_id: job.id,
        status: delivery.ok ? "sent" : "failed",
        provider_message_id: delivery.provider_message_id,
        response_json: delivery.response_json,
        error: delivery.error,
      },
    });
    if (resultError) {
      failed += 1;
      errors.push(resultError.message);
    } else if (delivery.ok) sent += 1;
    else failed += 1;
  }

  return { claimed: jobs.length, sent, failed, errors };
}
