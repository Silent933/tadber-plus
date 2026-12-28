import { NextResponse } from "next/server";
export async function GET() {
  return NextResponse.json({ ok: true, service: "tadber-web", mode: "store-low-load" });
}
