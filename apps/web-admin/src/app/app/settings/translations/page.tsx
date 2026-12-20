import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { dictionaries, type Locale } from "@/lib/i18n";
import { ConfirmSubmitButton } from "@/components/ui-client";
import { deleteTranslationAction, saveTranslationAction } from "./actions";

export default async function TranslationsSettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const { data: overrides, error } = await supabase
    .from("ui_translations")
    .select("id, locale, key, value, is_active")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("key", { ascending: true });

  const byLocale = new Map<string, any>();
  for (const row of overrides ?? []) byLocale.set(`${row.locale}:${row.key}`, row);
  const keys = Object.keys(dictionaries.ar);

  return (
    <main style={{ maxWidth: 1100, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>ترجمات الواجهة</h1>
      <p style={{ marginTop: 0, color: "#666" }}>
        تخصيص النصوص الظاهرة في القائمة لكل لغة. القيمة الافتراضية مستخدمة ما لم تضف ترجمة مفعّلة.
      </p>
      {error ? <p style={{ color: "#b42318", fontSize: 13 }}>تعذر تحميل الترجمات المخصصة: {error.message}. تأكد من تطبيق مسودة `ui_translations`.</p> : null}

      {(["ar", "en"] as Locale[]).map((locale) => (
        <section key={locale} style={{ ...card, marginTop: 16 }}>
          <h2 style={h2}>{locale === "ar" ? "العربية" : "English"}</h2>
          <div style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead><tr><th style={th}>المفتاح</th><th style={th}>القيمة والتخصيص</th><th style={th}>مفعّلة</th><th style={th}>حذف</th></tr></thead>
              <tbody>
                {keys.map((key) => {
                  const row = byLocale.get(`${locale}:${key}`);
                  return (
                    <tr key={`${locale}-${key}`}>
                      <td style={td}><code>{key}</code><div style={{ color: "#888", fontSize: 11 }}>{dictionaries[locale][key]}</div></td>
                      <td style={td}>
                        <form action={saveTranslationAction} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <input type="hidden" name="locale" value={locale} />
                          <input type="hidden" name="key" value={key} />
                          <input name="value" defaultValue={row?.value ?? dictionaries[locale][key] ?? ""} style={{ ...input, minWidth: 160 }} />
                          <label style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12 }}>
                            <input type="checkbox" name="is_active" defaultChecked={row?.is_active ?? false} /> تخصيص
                          </label>
                          <button type="submit" style={btn}>حفظ</button>
                        </form>
                      </td>
                      <td style={td}>{row ? (row.is_active ? "نعم" : "لا") : "افتراضي"}</td>
                      <td style={td}>
                        {row ? (
                          <form action={deleteTranslationAction}>
                            <input type="hidden" name="id" value={row.id} />
                            <ConfirmSubmitButton message="حذف التخصيص والعودة للقيمة الافتراضية؟" style={danger}>حذف</ConfirmSubmitButton>
                          </form>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "6px 8px", fontSize: 13 };
const btn: React.CSSProperties = { border: 0, borderRadius: 6, padding: "6px 10px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 12 };
const danger: React.CSSProperties = { border: "1px solid #c88", borderRadius: 6, padding: "5px 9px", background: "#fff5f5", color: "#a11", cursor: "pointer", fontSize: 12 };
