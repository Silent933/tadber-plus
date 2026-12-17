"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type DryRunRow = { row: number; variant_id: string; qty: number; unit_cost: number | null; batch_id: string | null; note: string | null };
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

function buildDryRun(fileName: string | null, csvText: string): DryRunResult | { error: string } {
  const parsed = parseCsv(csvText);
  if (!parsed.headers.length) return { error: "ملف CSV فارغ أو بدون صفوف." };
  const required = ["variant_id", "qty"];
  const missing = required.filter((h) => !parsed.headers.includes(h));
  if (missing.length) return { error: `أعمدة مطلوبة مفقودة: ${missing.join(", ")}` };
  const rows: DryRunRow[] = [];
  const errors: Array<{ row: number; field?: string; message: string }> = [];
  parsed.rows.forEach((r, idx) => {
    const rowNum = idx + 2;
    const variant_id = String(r.variant_id || "").trim();
    const qty = Number(String(r.qty || "").trim());
    const unitCostRaw = String(r.unit_cost ?? "").trim();
    const unit_cost = unitCostRaw === "" ? null : Number(unitCostRaw);
    const batch_id = String(r.batch_id ?? "").trim() || null;
    const note = String(r.note ?? "").trim() || null;
    if (!isUuid(variant_id)) errors.push({ row: rowNum, field: "variant_id", message: "variant_id يجب أن يكون UUID صالحًا" });
    if (!Number.isFinite(qty) || qty <= 0) errors.push({ row: rowNum, field: "qty", message: "qty يجب أن تكون رقمًا أكبر من 0" });
    if (unit_cost !== null && (!Number.isFinite(unit_cost) || unit_cost < 0)) errors.push({ row: rowNum, field: "unit_cost", message: "unit_cost يجب أن تكون رقمًا >= 0" });
    if (batch_id && !isUuid(batch_id)) errors.push({ row: rowNum, field: "batch_id", message: "batch_id يجب أن يكون UUID صالحًا" });
    rows.push({ row: rowNum, variant_id, qty, unit_cost, batch_id, note });
  });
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
  const dryRun = buildDryRun(file.name, csvText);
  if ("error" in dryRun) return { error: dryRun.error, warehouseId, csvText };
  return { success: `تم فحص الملف. الصفوف: ${dryRun.total_rows}، الأخطاء: ${dryRun.error_count}`, dryRun, csvText, warehouseId };
}

export async function commitOpeningStockImportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const warehouseId = t(formData.get("warehouse_id"));
  const csvText = t(formData.get("csv_text"));
  const idempotencyKey = t(formData.get("idempotency_key"));
  if (!warehouseId) return { error: "المستودع مفقود." };
  if (!idempotencyKey) return { error: "مفتاح idempotency مفقود." };
  if (!csvText) return { error: "نفّذ Dry Run أولاً (أو لم يتم تمرير CSV للحفظ)." };
  const dryRun = buildDryRun(null, csvText);
  if ("error" in dryRun) return { error: dryRun.error, csvText, warehouseId };
  if (dryRun.error_count > 0) return { error: "لا يمكن الاستيراد قبل إصلاح أخطاء CSV.", dryRun, csvText, warehouseId };
  if (!dryRun.rows.length) return { error: "لا توجد صفوف قابلة للاستيراد.", dryRun, csvText, warehouseId };

  const supabase = createClient();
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
    return { success: "تم استيراد الرصيد الافتتاحي سابقًا (idempotent).", details: `rows=${dryRun.rows.length}`, dryRun, csvText, warehouseId };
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
  return { success: "تم استيراد الرصيد الافتتاحي بنجاح.", details: `rows=${result?.imported_rows ?? dryRun.rows.length}`, warehouseId };
}
