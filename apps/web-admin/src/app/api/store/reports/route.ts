import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { hasPublicSupabaseEnv, publicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
function getClient() {
  if (!hasPublicSupabaseEnv()) return null;
  return createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Low-load: reads one published snapshot row (manual publish from desktop).
export async function GET(req: Request) {
  const db = getClient();
  if (!db) return NextResponse.json({ ok: false, error: "store_not_configured" }, { status: 503 });
  const url = new URL(req.url);
  const id = (url.searchParams.get("id") || "").trim();
  // Low-load: one snapshot row. Without explicit id, return the latest published snapshot
  // (desktop publishes under tenant id, not the literal "default").
  let query = db.from("store_reports_snapshot").select("id,payload_json,published_at,published_by");
  if (id) query = query.eq("id", id);
  const { data, error } = await query.order("published_at", { ascending: false }).limit(1).maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: "report_unavailable", detail: error.message }, { status: 503 });
  if (!data) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, report: data.payload_json, published_at: data.published_at }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=60" } });
}
