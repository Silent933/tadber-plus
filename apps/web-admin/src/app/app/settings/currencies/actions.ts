"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";

export type CurrencyActionState = { error?: string; success?: string };

function text(v: FormDataEntryValue | null) { return typeof v === "string" ? v.trim() : ""; }

export async function createCurrencyAction(_prev: CurrencyActionState, formData: FormData): Promise<CurrencyActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const code = text(formData.get("code")).toUpperCase();
  const name = text(formData.get("name"));
  const symbol = text(formData.get("symbol"));
  const decimals = Number(text(formData.get("decimals")) || "2");
  const isBase = formData.get("is_base") === "on";

  if (!/^[A-Z]{3}$/.test(code)) return { error: "رمز العملة يجب أن يكون 3 أحرف." };
  if (!name) return { error: "اسم العملة مطلوب." };
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6) return { error: "عدد الكسور يجب أن يكون بين 0 و 6." };

  const supabase = createClient();
  if (isBase) {
    await supabase.from("currencies").update({ is_base: false }).eq("tenant_id", ctx.profile.tenant_id).eq("is_base", true);
  }

  const { data, error } = await supabase.from("currencies").insert({
    tenant_id: ctx.profile.tenant_id,
    code,
    name,
    symbol: symbol || null,
    decimals,
    is_active: true,
    is_base: isBase
  }).select("id, code, name, symbol, decimals, is_active, is_base").single();

  if (error) return { error: error.message };

  if (isBase) {
    await supabase.from("tenants").update({ default_currency_code: code }).eq("id", ctx.profile.tenant_id);
  }

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "currency.create",
    entityType: "currency",
    entityId: data.id,
    after: data
  });

  revalidatePath("/app/settings/currencies");
  revalidatePath("/app");
  return { success: "تمت إضافة العملة." };
}

export async function createExchangeRateAction(_prev: CurrencyActionState, formData: FormData): Promise<CurrencyActionState> {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) return { error: "غير مصرح." };

  const base = text(formData.get("base_currency_code")).toUpperCase();
  const quote = text(formData.get("quote_currency_code")).toUpperCase();
  const rate = Number(text(formData.get("rate")));
  const rateDate = text(formData.get("rate_date"));
  const note = text(formData.get("source_note"));

  if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(quote)) return { error: "رموز العملات غير صالحة." };
  if (base === quote) return { error: "لا يمكن أن تكون العملة الأساسية والهدف نفسها." };
  if (!Number.isFinite(rate) || rate <= 0) return { error: "سعر الصرف يجب أن يكون أكبر من 0." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rateDate)) return { error: "تاريخ السعر غير صالح." };

  const supabase = createClient();
  const { data, error } = await supabase.from("exchange_rates").insert({
    tenant_id: ctx.profile.tenant_id,
    base_currency_code: base,
    quote_currency_code: quote,
    rate,
    rate_date: rateDate,
    source_note: note || null,
    created_by: ctx.profile.id
  }).select("id, base_currency_code, quote_currency_code, rate, rate_date, source_note").single();

  if (error) return { error: error.message };

  await writeAuditLog({
    tenantId: ctx.profile.tenant_id,
    actorUserId: ctx.profile.id,
    action: "exchange_rate.create",
    entityType: "exchange_rate",
    entityId: data.id,
    after: data
  });

  revalidatePath("/app/settings/currencies");
  return { success: "تم حفظ سعر الصرف." };
}
