"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type ActionState = { error?: string; success?: string; details?: string };
function t(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }
function nOrNull(v: FormDataEntryValue | null) { const s=t(v); if(!s) return null; const n=Number(s); return Number.isFinite(n)?n:null; }

export async function createInventoryCountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const warehouseId = t(formData.get('warehouse_id'));
  const notes = t(formData.get('notes')) || null;
  if (!warehouseId) return { error: "المستودع مطلوب." };
  const supabase = createClient();
  const { data, error } = await supabase.from('inventory_counts').insert({ tenant_id: ctx.profile.tenant_id, warehouse_id: warehouseId, notes, status: 'draft' }).select('id,warehouse_id,status').single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: 'inventory.count.create', entityType: 'inventory_count', entityId: data.id, after: data });
  revalidatePath('/app/inventory/counts');
  return { success: 'تم إنشاء جلسة جرد (مسودة).', details: `count=${data.id}` };
}

export async function addCountLineAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const countId = t(formData.get('count_id'));
  const variantId = t(formData.get('variant_id'));
  const expectedQty = nOrNull(formData.get('expected_qty')) ?? 0;
  const countedQty = nOrNull(formData.get('counted_qty'));
  const note = t(formData.get('note')) || null;
  if (!countId || !variantId) return { error: "معرف الجرد أو الصنف مفقود." };
  if (countedQty === null) return { error: "الكمية المعدودة مطلوبة." };
  const diff = countedQty - expectedQty;
  const supabase = createClient();
  const { data: count } = await supabase.from('inventory_counts').select('id,status').eq('tenant_id', ctx.profile.tenant_id).eq('id', countId).maybeSingle();
  if (!count) return { error: 'جلسة الجرد غير موجودة.' };
  if (['approved','cancelled'].includes(String(count.status))) return { error: 'لا يمكن تعديل جرد معتمد أو ملغي.' };
  const { data: existingLine } = await supabase
    .from('inventory_count_lines')
    .select('id')
    .eq('tenant_id', ctx.profile.tenant_id)
    .eq('count_id', countId)
    .eq('variant_id', variantId)
    .is('batch_id', null)
    .maybeSingle();

  const payload = { tenant_id: ctx.profile.tenant_id, count_id: countId, variant_id: variantId, expected_qty: expectedQty, counted_qty: countedQty, difference_qty: diff, note };
  const lineRes = existingLine?.id
    ? await supabase.from('inventory_count_lines').update(payload).eq('tenant_id', ctx.profile.tenant_id).eq('id', existingLine.id).select('id,count_id,variant_id,expected_qty,counted_qty,difference_qty').single()
    : await supabase.from('inventory_count_lines').insert(payload).select('id,count_id,variant_id,expected_qty,counted_qty,difference_qty').single();
  const { data, error } = lineRes;
  if (error) return { error: error.message };
  if (String(count.status) === 'draft') {
    await supabase.from('inventory_counts').update({ status: 'in_progress' }).eq('tenant_id', ctx.profile.tenant_id).eq('id', countId);
  }
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: 'inventory.count.line_upsert', entityType: 'inventory_count_line', entityId: data.id, after: data });
  revalidatePath('/app/inventory/counts');
  revalidatePath(`/app/inventory/counts/${countId}`);
  return { success: 'تم حفظ سطر الجرد.', details: `line=${data.id}` };
}

export async function fillExpectedQtyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const countId = t(formData.get('count_id'));
  if (!countId) return { error: 'معرف الجرد مفقود.' };
  const supabase = createClient();
  const { data: count } = await supabase.from('inventory_counts')
    .select('id,warehouse_id,status').eq('tenant_id', ctx.profile.tenant_id).eq('id', countId).maybeSingle();
  if (!count) return { error: 'جلسة الجرد غير موجودة.' };
  if (['approved','cancelled'].includes(String(count.status))) return { error: 'لا يمكن تعبئة جرد معتمد أو ملغي.' };

  const [{ data: lines }, { data: stock }] = await Promise.all([
    supabase.from('inventory_count_lines').select('id,variant_id,expected_qty,counted_qty,difference_qty')
      .eq('tenant_id', ctx.profile.tenant_id).eq('count_id', countId).limit(2000),
    supabase.from('stock_items').select('variant_id,on_hand_qty')
      .eq('tenant_id', ctx.profile.tenant_id).eq('warehouse_id', count.warehouse_id).limit(5000),
  ]);
  const onHand = new Map((stock ?? []).map((s: any) => [s.variant_id, Number(s.on_hand_qty)]));
  let updated = 0;
  for (const line of lines ?? []) {
    const expected = onHand.get(line.variant_id) ?? 0;
    const counted = line.counted_qty == null ? null : Number(line.counted_qty);
    await supabase.from('inventory_count_lines').update({
      expected_qty: expected,
      difference_qty: counted == null ? null : counted - expected,
      updated_at: new Date().toISOString(),
    }).eq('tenant_id', ctx.profile.tenant_id).eq('id', line.id);
    updated++;
  }
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: 'inventory.count.fill_expected', entityType: 'inventory_count', entityId: countId, after: { lines: updated, warehouse_id: count.warehouse_id } });
  revalidatePath(`/app/inventory/counts/${countId}`);
  return { success: `تم تعبئة الكميات المتوقعة لـ ${updated} سطر من رصيد المستودع.` };
}

export async function submitCountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const countId = t(formData.get('count_id'));
  if (!countId) return { error: 'معرف الجرد مفقود.' };
  const supabase = createClient();
  const { data: before } = await supabase.from('inventory_counts').select('id,status').eq('tenant_id', ctx.profile.tenant_id).eq('id', countId).maybeSingle();
  if (!before) return { error: 'جلسة الجرد غير موجودة.' };
  if (['approved','cancelled'].includes(String(before.status))) return { error: 'لا يمكن تسليم جرد معتمد أو ملغي.' };
  const { data, error } = await supabase.from('inventory_counts').update({ status: 'submitted' }).eq('tenant_id', ctx.profile.tenant_id).eq('id', countId).select('id,status').single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: 'inventory.count.submit', entityType: 'inventory_count', entityId: countId, before, after: data });
  revalidatePath('/app/inventory/counts');
  revalidatePath(`/app/inventory/counts/${countId}`);
  return { success: 'تم تسليم الجرد للمراجعة.' };
}

export async function approveCountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const countId = t(formData.get('count_id'));
  const idempotencyKey = t(formData.get('idempotency_key'));
  if (!countId) return { error: 'معرف الجرد مفقود.' };
  if (!idempotencyKey) return { error: 'مفتاح idempotency مفقود.' };
  const supabase = createClient();
  const { data, error } = await supabase.rpc('inventory_approve_count', { p: { tenant_id: ctx.profile.tenant_id, count_id: countId, idempotency_key: idempotencyKey } });
  if (error) return { error: error.message };
  const result = (data ?? {}) as any;
  if (result?.status === 'duplicate') return { success: 'تم اعتماد الجرد سابقًا (idempotent).', details: `count=${countId}` };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: 'inventory.count.approve', entityType: 'inventory_count', entityId: countId, after: result });
  revalidatePath('/app/inventory/counts');
  revalidatePath(`/app/inventory/counts/${countId}`);
  revalidatePath('/app/inventory/stock-items');
  revalidatePath('/app/inventory/movements');
  return { success: 'تم اعتماد الجرد وإنشاء فروقات المخزون.', details: `count=${countId}` };
}

export async function cancelCountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };
  const countId = t(formData.get('count_id'));
  const reason = t(formData.get('reason')) || null;
  if (!countId) return { error: 'معرف الجرد مفقود.' };
  const supabase = createClient();
  const { data: before } = await supabase.from('inventory_counts').select('id,status,notes').eq('tenant_id', ctx.profile.tenant_id).eq('id', countId).maybeSingle();
  if (!before) return { error: 'جلسة الجرد غير موجودة.' };
  if (String(before.status) === 'approved') return { error: 'لا يمكن إلغاء جرد معتمد.' };
  if (String(before.status) === 'cancelled') return { success: 'الجرد ملغي بالفعل.' };
  const { data, error } = await supabase.from('inventory_counts').update({ status: 'cancelled', notes: reason ? [before.notes, `cancel: ${reason}`].filter(Boolean).join(' | ') : before.notes }).eq('tenant_id', ctx.profile.tenant_id).eq('id', countId).select('id,status,notes').single();
  if (error) return { error: error.message };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: 'inventory.count.cancel', entityType: 'inventory_count', entityId: countId, before, after: data });
  revalidatePath('/app/inventory/counts');
  revalidatePath(`/app/inventory/counts/${countId}`);
  return { success: 'تم إلغاء الجرد.' };
}
