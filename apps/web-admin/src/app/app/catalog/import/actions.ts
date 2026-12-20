"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ImportState = {
  error?: string;
  token?: string;
  rows?: Record<string, string>[];
  issues?: string[];
  result?: unknown;
  committed?: boolean;
};

const HEADERS = ["name_ar", "name_en", "type", "category_name", "base_unit_code", "track_stock", "track_batches", "is_expirable", "default_cost_method", "sku", "barcode", "base_price", "price_currency", "price_list_name"];

function hash(input: string) {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

function parseCsv(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += ch;
  }
  row.push(field);
  rows.push(row);
  const header = rows.shift()?.map((h) => h.trim().toLowerCase()) ?? [];
  const unknown = header.filter((h) => !HEADERS.includes(h));
  if (unknown.length) throw new Error(`أعمدة غير معروفة: ${unknown.join(", ")}`);
  if (!header.includes("name_ar")) throw new Error("العمود name_ar مطلوب.");
  return rows.filter((r) => r.some((v) => v.trim())).map((r) => {
    const out: Record<string, string> = {};
    header.forEach((h, i) => { out[h] = (r[i] ?? "").trim(); });
    return out;
  });
}

export async function importCsvAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const mode = String(formData.get("mode") ?? "dry");
  const csv = String(formData.get("csv") ?? "");
  const token = hash(csv.trim());
  if (mode === "commit" && String(formData.get("token") ?? "") !== token) {
    return { error: "تغير محتوى الملف بعد المعاينة. أعد Dry-run." };
  }
  let rows: Record<string, string>[];
  try { rows = parseCsv(csv); } catch (e) { return { error: e instanceof Error ? e.message : "تعذر قراءة CSV." }; }
  if (!rows.length) return { error: "الملف فارغ." };
  if (rows.length > 500) return { error: "الحد الأقصى 500 صف لكل استيراد." };

  const supabase = createClient();
  const issues: string[] = [];
  const [{ data: categories }, { data: units }, { data: priceLists }] = await Promise.all([
    supabase.from("categories").select("name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(500),
    supabase.from("units").select("code").eq("tenant_id", ctx.profile.tenant_id).limit(500),
    supabase.from("price_lists").select("name_ar").eq("tenant_id", ctx.profile.tenant_id).limit(500),
  ]);
  const categoryNames = new Set((categories ?? []).map((c) => c.name_ar));
  const unitCodes = new Set((units ?? []).map((u) => u.code));
  const priceNames = new Set((priceLists ?? []).map((p) => p.name_ar));

  rows.forEach((r, i) => {
    const n = i + 2;
    if (!r.name_ar) issues.push(`صف ${n}: name_ar مطلوب.`);
    const type = r.type || "product";
    if (!["product", "service", "bundle"].includes(type)) issues.push(`صف ${n}: type غير صالح.`);
    const cost = r.default_cost_method || "average";
    if (!["average", "last"].includes(cost)) issues.push(`صف ${n}: default_cost_method غير صالح.`);
    if (r.category_name && !categoryNames.has(r.category_name)) issues.push(`صف ${n}: التصنيف "${r.category_name}" غير موجود.`);
    if (r.base_unit_code && !unitCodes.has(r.base_unit_code)) issues.push(`صف ${n}: الوحدة "${r.base_unit_code}" غير موجودة.`);
    if (r.base_price) {
      const price = Number(r.base_price);
      if (!Number.isFinite(price) || price < 0) issues.push(`صف ${n}: base_price غير صالح.`);
      if (!r.base_unit_code) issues.push(`صف ${n}: base_unit_code مطلوب عند وجود سعر.`);
    }
    if (r.price_list_name && !priceNames.has(r.price_list_name)) issues.push(`صف ${n}: قائمة السعر "${r.price_list_name}" غير موجودة.`);
  });

  if (mode === "dry" || issues.length) return { token, rows, issues };

  const { data, error } = await supabase.rpc("import_catalog_rows_draft", {
    p_tenant_id: ctx.profile.tenant_id,
    p_rows: rows,
  });
  if (error) return { error: error.message, token, rows, issues };
  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "catalog.csv_import",
    entityType: "catalog_import",
    after: { rows: rows.length, result: data },
  });
  revalidatePath("/app/catalog/products");
  return { token, rows, issues, result: data, committed: true };
}
