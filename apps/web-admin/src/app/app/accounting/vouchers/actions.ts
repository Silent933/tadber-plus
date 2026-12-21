"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageAccounting } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { friendlyAccountingError } from "../action-errors";

export type VoucherActionState = { error?: string; success?: string; result?: unknown };
function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createVoucherAction(_prev: VoucherActionState, formData: FormData): Promise<VoucherActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageAccounting(ctx)) return { error: "غير مصرح." };
  const voucherType = text(formData.get("voucher_type")) || "receipt";
  const amount = Number(text(formData.get("amount")) || "0");
  const accountId = text(formData.get("account_id"));
  const counterpartyAccountId = text(formData.get("counterparty_account_id"));
  if (!accountId || !counterpartyAccountId) return { error: "الحساب والحساب المقابل مطلوبان." };
  if (!(amount > 0)) return { error: "المبلغ يجب أن يكون أكبر من 0." };

  const supabase = createClient();
  const { data, error } = await supabase.rpc("accounting_create_voucher", {
    p: {
      tenant_id: ctx.profile.tenant_id,
      voucher_type: voucherType,
      voucher_date: text(formData.get("voucher_date")) || new Date().toISOString().slice(0, 10),
      account_id: accountId,
      counterparty_account_id: counterpartyAccountId,
      amount,
      currency_code: text(formData.get("currency_code")) || "USD",
      exchange_rate: Number(text(formData.get("exchange_rate")) || "1"),
      reference_no: text(formData.get("reference_no")) || null,
      description: text(formData.get("description")) || null,
      status: "posted",
    },
  });
  if (error) return { error: friendlyAccountingError(error.message) };
  await writeAuditLog({ tenantId: ctx.profile.tenant_id, actorUserId: ctx.profile.id, action: `accounting.voucher.${voucherType}.create`, entityType: "voucher", entityId: (data as any)?.voucher_id ?? null, after: data });
  revalidatePath("/app/accounting/vouchers");
  revalidatePath("/app/accounting/journals");
  return { success: "تم حفظ السند.", result: data };
}
