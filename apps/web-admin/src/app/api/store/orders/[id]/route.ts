import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { hasPublicSupabaseEnv, publicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

function getClient() {
  if (!hasPublicSupabaseEnv()) return null;
  return createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const db = getClient();
  if (!db) return NextResponse.json({ ok: false, error: "store_not_configured" }, { status: 503 });
  const id = String(params.id || "");
  const { data, error } = await db.from("store_orders_public").select("id,status,total,currency_code,created_at").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: "order_unavailable", detail: error.message }, { status: 503 });
  if (!data) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, order: data }, { headers: { "Cache-Control": "no-store" } });
}
