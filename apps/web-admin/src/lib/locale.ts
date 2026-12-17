import { cookies } from "next/headers";
import type { Locale } from "@/lib/i18n";

export const LOCALE_COOKIE = "tadber_locale";

export function getLocale(): Locale {
  return cookies().get(LOCALE_COOKIE)?.value === "en" ? "en" : "ar";
}
