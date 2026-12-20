import "server-only";

import { unstable_noStore as noStore } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Locale } from "@/lib/i18n";
import { dictionaries } from "@/lib/i18n";

export type UiTranslationRow = {
  id: string;
  locale: Locale;
  key: string;
  value: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
};

export async function loadTenantTranslations(tenantId: string, locale: Locale): Promise<Record<string, string>> {
  noStore();
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ui_translations")
    .select("key, value, is_active")
    .eq("tenant_id", tenantId)
    .eq("locale", locale)
    .eq("is_active", true);

  if (error || !data) {
    // Table may not exist yet (draft migration). Fall back silently to built-in dictionary.
    return {};
  }
  const out: Record<string, string> = {};
  for (const row of data) {
    if (typeof row.key === "string" && typeof row.value === "string" && row.value.trim()) {
      out[row.key] = row.value;
    }
  }
  return out;
}

export function makeTranslator(locale: Locale, overrides?: Record<string, string>) {
  return (key: string): string => {
    if (overrides && typeof overrides[key] === "string" && overrides[key]) return overrides[key];
    return dictionaries[locale][key] ?? dictionaries.ar[key] ?? key;
  };
}
