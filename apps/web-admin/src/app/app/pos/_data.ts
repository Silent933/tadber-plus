import "server-only";
import { createClient } from "@/lib/supabase/server";

export type PosBranch = { id: string; name: string | null; is_active: boolean | null };
export type PosWarehouse = { id: string; name_ar: string | null; code: string | null; branch_id: string | null; is_active: boolean | null };
export type PosPaymentMethod = { id: string; name: string | null; type: string | null; is_active: boolean | null };
export type PosExchangeRate = { id: string; base_currency_code: string; quote_currency_code: string; rate: number; rate_date: string };

export type PosShiftRow = {
  id: string;
  branch_id: string;
  terminal_id: string | null;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number | null;
  closing_cash: number | null;
  expected_cash: number | null;
  cash_difference: number | null;
  status: "open" | "closed" | "cancelled" | string;
  note: string | null;
};

export async function loadPosContext(tenantId: string) {
  const supabase = createClient();
  const [branches, warehouses, paymentMethods, rates, terminals] = await Promise.all([
    supabase.from("branches").select("id,name,is_active").eq("tenant_id", tenantId).eq("is_active", true).order("name", { ascending: true }).limit(200),
    supabase.from("warehouses").select("id,name_ar,code,branch_id,is_active").eq("tenant_id", tenantId).eq("is_active", true).order("is_default", { ascending: false }).order("name_ar", { ascending: true }).limit(300),
    supabase.from("payment_methods").select("id,name,type,is_active").eq("tenant_id", tenantId).eq("is_active", true).order("name", { ascending: true }).limit(200),
    supabase.from("exchange_rates").select("id,base_currency_code,quote_currency_code,rate,rate_date").eq("tenant_id", tenantId).order("rate_date", { ascending: false }).limit(200),
    supabase.from("pos_terminals").select("id,code,name,branch_id,warehouse_id,is_active").eq("tenant_id", tenantId).eq("is_active", true).order("code", { ascending: true }).limit(200),
  ]);

  return {
    branches: (branches.data ?? []) as PosBranch[],
    warehouses: (warehouses.data ?? []) as PosWarehouse[],
    paymentMethods: (paymentMethods.data ?? []) as PosPaymentMethod[],
    exchangeRates: (rates.data ?? []) as PosExchangeRate[],
    terminals: (terminals.data ?? []) as Array<{ id: string; code: string; name: string | null; branch_id: string | null; warehouse_id: string | null }>,
    warnings: [branches.error?.message, warehouses.error?.message, paymentMethods.error?.message, rates.error?.message, terminals.error?.message].filter(Boolean) as string[],
  };
}

export async function loadCurrentShift(tenantId: string, userId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("pos_shifts")
    .select("id,branch_id,terminal_id,opened_at,closed_at,opening_cash,closing_cash,expected_cash,cash_difference,status,note")
    .eq("tenant_id", tenantId)
    .eq("opened_by", userId)
    .eq("status", "open")
    .order("opened_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return { shift: (data ?? null) as PosShiftRow | null, error: error?.message ?? null };
}

export async function loadRecentInvoices(tenantId: string, shiftId: string | null, limit = 20) {
  const supabase = createClient();
  let query = supabase
    .from("sales_invoices")
    .select("id,invoice_no,local_invoice_no,total,paid_total,balance_due,currency_code,status,posted_at")
    .eq("tenant_id", tenantId)
    .order("posted_at", { ascending: false })
    .limit(limit);
  if (shiftId) query = query.eq("shift_id", shiftId);
  const { data, error } = await query;
  return { invoices: (data ?? []) as any[], error: error?.message ?? null };
}
