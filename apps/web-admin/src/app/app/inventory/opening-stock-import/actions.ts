"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type DryRunRow = {
  row: number;
  variant_id: string;
  qty: number;
  unit_cost: number | null;
  batch_id: string | null;
  note: string | null;
  source_ref?: string | null;
  warehouse_id?: string | null;
};
export type DryRunResult = {
  file_name: string | null;
  total_rows: number;
  valid_rows: number;
  error_count: number;
  errors: Array<{ row: number; field?: string; message: string }>;
  preview: DryRunRow[];
  rows: DryRunRow[];
};

export type ActionState = { error?: string; success?: string; details?: string; dryRun?: DryRunResult; csvText?: string; warehouseId?: string };

function t(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]; const next = src[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { field += '"'; i++; continue; }
      if (ch === '"') { inQuotes = false; continue; }
      field += ch; continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ",") { row.push(field); field = ""; continue; }
    if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; continue; }
    field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  const clean = rows.filter(r => r.some(c => String(c ?? "").trim() !== ""));
  if (!clean.length) return { headers: [], rows: [] };
  const headers = clean[0].map((h) => String(h || "").trim().replace(/^\uFEFF/, ""));
  const data = clean.slice(1).map((r) => { const out: Record<string, string> = {}; headers.forEach((h, i) => { out[h] = String(r[i] ?? "").trim(); }); return out; });
  return { headers, rows: data };
}

function isUuid(v: string) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v); }

async function resolveVariantIds(
  supabase: ReturnType<typeof createClient>,
  tenantId: string,
  refs: Array<{ row: number; variant_id?: string; sku?: string; barcode?: string }>
) {
  const skuValues = Array.from(new Set(refs.map(r => (r.sku || "").trim()).filter(Boolean)));
  const barcodeValues = Array.from(new Set(refs.map(r => (r.barcode || "").trim()).filter(Boolean)));

  const skuMap = new Map<string, string[]>();
  if (skuValues.length) {
    const { data, error } = await supabase
      .from("product_variants")
      .select("id,sku")
      .eq("tenant_id", tenantId)
      .in("sku", skuValues)
      .limit(1000);
    if (error) throw new Error(`تعذر قراءة SKU: ${error.message}`);
    for (const row of (data ?? []) as any[]) {
      const sku = String(row.sku || "").trim();
      if (!sku) continue;
      const arr = skuMap.get(sku) ?? [];
      arr.push(row.id);
      skuMap.set(sku, arr);
    }
  }

  const barcodeMap = new Map<string, string[]>();
  if (barcodeValues.length) {
    const { data, error } = await supabase
      .from("product_barcodes")
      .select("variant_id,barcode")
      .eq("tenant_id", tenantId)
      .in("barcode", barcodeValues)
      .limit(2000);
    if (error) throw new Error(`تعذر قراءة الباركود: ${error.message}`);
    for (const row of (data ?? []) as any[]) {
      const barcode = String(row.barcode || "").trim();
      const variantId = String(row.variant_id || "").trim();
      if (!barcode || !variantId) continue;
      const arr = barcodeMap.get(barcode) ?? [];
      if (!arr.includes(variantId)) arr.push(variantId);
      barcodeMap.set(barcode, arr);
    }
  }

  return { skuMap, barcodeMap };
}

async function buildDryRun(
  supabase: ReturnType<typeof createClient>,
  tenantId: string,
  warehouseId: string,
  fileName: string | null,
  csvText: string
): Promise<DryRunResult | { error: string }> {
  const parsed = parseCsv(csvText);
  if (!parsed.headers.length) return { error: "ملف CSV فارغ أو بدون رأس أعمدة." };
  const hasVariantId = parsed.headers.includes("variant_id");
  const hasSku = parsed.headers.includes("sku");
  const hasBarcode = parsed.headers.includes("barcode");
  if (!hasVariantId && !hasSku && !hasBarcode) {
    return { error: "يجب توفير أحد الأعمدة: variant_id أو sku أو barcode (بالإضافة إلى qty)." };
  }
  if (!parsed.headers.includes("qty")) return { error: "عمود qty مطلوب." };

  const baseRows = parsed.rows.map((r, idx) => ({
    row: idx + 2,
    variant_id_raw: String(r.variant_id || "").trim(),
    sku: String(r.sku || "").trim(),
    barcode: String(r.barcode || "").trim(),
    warehouse_id: String(r.warehouse_id ?? "").trim() || null,
    qty: Number(String(r.qty || "").trim()),
    unitCostRaw: String(r.unit_cost ?? "").trim(),
    batch_id: String(r.batch_id ?? "").trim() || null,
    note: String(r.note ?? "").trim() || null,
  }));

  let maps: { skuMap: Map<string, string[]>; barcodeMap: Map<string, string[]> };
  try {
    maps = await resolveVariantIds(supabase, tenantId, baseRows);
  } catch (e: any) {
    return { error: e?.message || "تعذر تحليل بيانات CSV." };
  }

  const rows: DryRunRow[] = [];
  const errors: Array<{ row: number; field?: string; message: string }> = [];

  for (const r of baseRows) {
    const unit_cost = r.unitCostRaw === "" ? null : Number(r.unitCostRaw);
    let variant_id = r.variant_id_raw;
    let source_ref: string | null = null;

    if (r.warehouse_id && !isUuid(r.warehouse_id)) {
      errors.push({ row: r.row, field: "warehouse_id", message: "warehouse_id ليس UUID صالحًا" });
    } else if (r.warehouse_id && r.warehouse_id !== warehouseId) {
      errors.push({ row: r.row, field: "warehouse_id", message: "warehouse_id في الصف لا يطابق المستودع المختار (الاستيراد الحالي يدعم مستودعًا واحدًا لكل عملية)." });
    }

    if (variant_id) {
      source_ref = `variant_id:${variant_id}`;
      if (!isUuid(variant_id)) errors.push({ row: r.row, field: "variant_id", message: "variant_id ليس UUID صالحًا" });
    } else if (r.sku) {
      source_ref = `sku:${r.sku}`;
      const matches = maps.skuMap.get(r.sku) ?? [];
      if (matches.length === 0) errors.push({ row: r.row, field: "sku", message: `لم يتم العثور على SKU: ${r.sku}` });
      else if (matches.length > 1) errors.push({ row: r.row, field: "sku", message: `SKU غير فريد (${matches.length} مطابقات): ${r.sku}` });
      else variant_id = matches[0];
    } else if (r.barcode) {
      source_ref = `barcode:${r.barcode}`;
      const matches = maps.barcodeMap.get(r.barcode) ?? [];
      if (matches.length === 0) errors.push({ row: r.row, field: "barcode", message: `لم يتم العثور على الباركود: ${r.barcode}` });
      else if (matches.length > 1) errors.push({ row: r.row, field: "barcode", message: `الباركود مرتبط بأكثر من صنف (${matches.length}): ${r.barcode}` });
      else variant_id = matches[0];
    } else {
      errors.push({ row: r.row, field: "variant_id", message: "يجب توفير variant_id أو sku أو barcode" });
    }

    if (!Number.isFinite(r.qty) || r.qty <= 0) errors.push({ row: r.row, field: "qty", message: "qty يجب أن يكون رقمًا أكبر من 0" });
    if (unit_cost !== null && (!Number.isFinite(unit_cost) || unit_cost < 0)) errors.push({ row: r.row, field: "unit_cost", message: "unit_cost يجب أن يكون رقمًا >= 0" });
    if (r.batch_id && !isUuid(r.batch_id)) errors.push({ row: r.row, field: "batch_id", message: "batch_id ليس UUID صالحًا" });

    rows.push({ row: r.row, variant_id, qty: r.qty, unit_cost, batch_id: r.batch_id, note: r.note, source_ref, warehouse_id: r.warehouse_id });
  }

  const badRows = new Set(errors.map(e => e.row)).size;
  return { file_name: fileName, total_rows: rows.length, valid_rows: rows.length - badRows, error_count: errors.length, errors: errors.slice(0, 200), preview: rows.slice(0, 30), rows };
}

export async function dryRunOpeningStockImportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const warehouseId = t(formData.get("warehouse_id"));
  const file = formData.get("file");
  if (!warehouseId) return { error: "اختر المستودع أولاً." };
  if (!(file instanceof File) || !file.name) return { error: "اختر ملف CSV." };
  const csvText = await file.text();
  if (!csvText.trim()) return { error: "الملف فارغ." };

  const supabase = createClient();
  const dryRun = await buildDryRun(supabase, ctx.profile.tenant_id, warehouseId, file.name, csvText);
  if ("error" in dryRun) return { error: dryRun.error, warehouseId, csvText };
  return { success: `تم فحص الملف. الصفوف: ${dryRun.total_rows}، الصالحة: ${dryRun.valid_rows}، الأخطاء: ${dryRun.error_count}`, dryRun, csvText, warehouseId };
}

export async function commitOpeningStockImportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const warehouseId = t(formData.get("warehouse_id"));
  const csvText = t(formData.get("csv_text"));
  const idempotencyKey = t(formData.get("idempotency_key"));
  if (!warehouseId) return { error: "المستودع مفقود." };
  if (!idempotencyKey) return { error: "مفتاح idempotency مفقود." };
  if (!csvText) return { error: "نفّذ Dry Run أولاً (أو أعد رفع ملف CSV صالح)." };

  const supabase = createClient();
  const dryRun = await buildDryRun(supabase, ctx.profile.tenant_id, warehouseId, null, csvText);
  if ("error" in dryRun) return { error: dryRun.error, csvText, warehouseId };
  if (dryRun.error_count > 0) return { error: "لا يمكن الاستيراد قبل إصلاح أخطاء CSV.", dryRun, csvText, warehouseId };
  if (!dryRun.rows.length) return { error: "لا توجد صفوف صالحة للاستيراد.", dryRun, csvText, warehouseId };

  const { data, error } = await supabase.rpc("inventory_import_opening_stock_commit", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      warehouse_id: warehouseId,
      idempotency_key: idempotencyKey,
      rows: dryRun.rows.map(r => ({ variant_id: r.variant_id, qty: r.qty, unit_cost: r.unit_cost, batch_id: r.batch_id, note: r.note })),
    },
  });
  if (error) return { error: error.message, dryRun, csvText, warehouseId };
  const result = (data ?? {}) as any;
  if (result?.status === "duplicate") {
    return { success: "تم استيراد الأرصدة الافتتاحية سابقًا (idempotent).", details: `rows=${dryRun.rows.length}`, dryRun, csvText, warehouseId };
  }

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "inventory.opening_stock_import.commit",
    entityType: "warehouse",
    entityId: warehouseId,
    after: { warehouse_id: warehouseId, imported_rows: result?.imported_rows ?? dryRun.rows.length, movement_ids: result?.movement_ids ?? [] },
  });

  revalidatePath("/app/inventory/opening-stock-import");
  revalidatePath("/app/inventory/stock-items");
  revalidatePath("/app/inventory/movements");
  return { success: "تم استيراد الأرصدة الافتتاحية بنجاح.", details: `rows=${result?.imported_rows ?? dryRun.rows.length}`, warehouseId };
}
