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

type Line = { variant_id?: string; sku?: string; barcode?: string; qty?: number };

// Atomic/low-load order intake: DB function checks availability and inserts order+lines in one transaction.
// Fallback (if RPC missing) is intentionally NOT used to avoid non-atomic race conditions.
export async function POST(req: Request) {
  const db = getClient();
  if (!db) return NextResponse.json({ ok: false, error: "store_not_configured" }, { status: 503 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 }); }

  const customer = body?.customer || {};
  const lines: Line[] = Array.isArray(body?.lines) ? body.lines : [];
  const cleanLines = lines.map((l) => ({
    variant_id: l.variant_id || null,
    sku: l.sku || null,
    barcode: l.barcode || null,
    qty: Math.max(0, Number(l.qty || 0)),
  })).filter((l) => l.qty > 0 && (l.variant_id || l.sku || l.barcode));
  if (!cleanLines.length) return NextResponse.json({ ok: false, error: "empty_cart" }, { status: 400 });
  if (!String(customer.name || "").trim() || !String(customer.phone || "").trim()) {
    return NextResponse.json({ ok: false, error: "customer_required" }, { status: 400 });
  }

  const payload = {
    p_source: "web_pwa",
    p_customer_name: String(customer.name).trim().slice(0, 120),
    p_customer_phone: String(customer.phone).trim().slice(0, 60),
    p_customer_address: String(customer.address || "").trim().slice(0, 300),
    p_note: String(body?.note || "").trim().slice(0, 500),
    p_currency_code: String(body?.currency_code || "SYP").trim().slice(0, 8),
    p_idempotency_key: String(body?.idempotency_key || "").trim().slice(0, 120) || null,
    p_lines: cleanLines,
  };

  const { data, error } = await db.rpc("store_create_order", payload);
  if (error) {
    const msg = String(error.message || "order_unavailable");
    const code = msg.includes("out_of_stock") ? 409 : msg.includes("not_found") ? 404 : 503;
    return NextResponse.json({ ok: false, error: "order_rejected", detail: msg }, { status: code });
  }
  return NextResponse.json({ ok: true, order: data }, { status: 201 });
}
