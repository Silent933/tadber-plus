import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth";

/** Flushes local POS outbox events through the user's JWT (RLS-aware). */
export async function POST(request: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authUser || !ctx.profile) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const events = Array.isArray(body?.events) ? body.events : [];
  if (events.length === 0) return NextResponse.json({ ok: true, pushed: 0 });
  const supabase = createClient();
  const { data, error } = await supabase.rpc("pos_sync_push", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      events: events.map((e: any) => ({
        event_id: e.id,
        event_type: e.eventType,
        aggregate_type: e.eventType?.startsWith("pos.invoice") ? "sales_invoice" : e.eventType?.startsWith("pos.return") ? "sales_return" : "pos_shift",
        aggregate_id: e.entityId,
        payload: e.payload ?? {},
      })),
      idempotency_key: `sync_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    },
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, result: data });
}
