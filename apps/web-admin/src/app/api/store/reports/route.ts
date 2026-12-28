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
  const id = (url.searchParams.get("id") || "default").trim() || "default";
  const { data, error } = await db.from("store_reports_snapshot").select("id,payload_json,published_at,published_by").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: "report_unavailable", detail: error.message }, { status: 503 });
  if (!data) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, report: data.payload_json, published_at: data.published_at }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=60" } });
}
