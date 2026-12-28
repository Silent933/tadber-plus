import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { hasPublicSupabaseEnv, publicEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

function getClient() {
  if (!hasPublicSupabaseEnv()) return null;
  return createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Low-load catalog: reads only published snapshot rows (small payload), never full inventory joins.
export async function GET(req: Request) {
  const db = getClient();
  if (!db) return NextResponse.json({ ok: false, error: "store_not_configured" }, { status: 503 });
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim();
  const barcode = (url.searchParams.get("barcode") || "").trim();
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 40)));

  let query = db.from("store_catalog_snapshot").select("id,variant_id,sku,barcode,name,price,currency_code,image_url,is_active,available_qty,updated_at")
    .eq("is_active", true).limit(limit).order("name", { ascending: true });
  if (barcode) query = query.eq("barcode", barcode);
  else if (q) query = query.or(`name.ilike.%${q.replace(/[%_,]/g, "")}%,sku.ilike.%${q.replace(/[%_,]/g, "")}%,barcode.ilike.%${q.replace(/[%_,]/g, "")}%`);

  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: "catalog_unavailable", detail: error.message }, { status: 503 });
  return NextResponse.json({ ok: true, items: data || [], source: "snapshot" }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=60" } });
}
