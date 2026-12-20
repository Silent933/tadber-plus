import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext } from "@/lib/auth";

export async function GET(request: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authUser || !ctx.profile) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const invoiceId = new URL(request.url).searchParams.get("invoice_id") || "";
  if (!invoiceId) return NextResponse.json({ error: "invoice_id is required" }, { status: 400 });
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sales_invoice_lines")
    .select("id,variant_id,qty,unit_price,line_total")
    .eq("tenant_id", ctx.profile.tenant_id)
    .eq("invoice_id", invoiceId)
    .order("line_no", { ascending: true })
    .limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ data: data ?? [] });
}
