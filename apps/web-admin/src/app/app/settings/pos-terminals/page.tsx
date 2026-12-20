import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { PosTerminalForm } from "./pos-terminal-form";
import { togglePosTerminalActiveAction } from "./actions";

export default async function PosTerminalsSettingsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  const supabase = createClient();
  const [terminalsRes, branchesRes, warehousesRes] = await Promise.all([
    supabase.from("pos_terminals").select("id, code, name, branch_id, warehouse_id, is_active")
      .eq("tenant_id", ctx.profile.tenant_id).order("code", { ascending: true }),
    supabase.from("branches").select("id, name").eq("tenant_id", ctx.profile.tenant_id).order("name", { ascending: true }),
    supabase.from("warehouses").select("id, name_ar, name_en, code").eq("tenant_id", ctx.profile.tenant_id).order("name_ar", { ascending: true })
  ]);

  const branchNames = new Map((branchesRes.data ?? []).map((b: any) => [b.id, b.name]));
  const warehouseNames = new Map((warehousesRes.data ?? []).map((w: any) => [w.id, w.name_ar || w.name_en || w.code || w.id]));
  const warnings = [terminalsRes.error?.message, branchesRes.error?.message, warehousesRes.error?.message].filter(Boolean) as string[];

  return (
    <main style={{ maxWidth: 1000, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>طرفيات نقطة البيع</h1>
      <p style={{ marginTop: 0, color: "#666" }}>كل طرفية تمثل جهاز كاشير يمكنه فتح وردية وإصدار فواتير.</p>
      {warnings.length ? <p style={{ color: "#b42318", fontSize: 13 }}>تنبيهات تحميل البيانات: {warnings.join(" | ")}</p> : null}
      <PosTerminalForm
        branches={(branchesRes.data ?? []).map((b: any) => ({ id: b.id, name: b.name }))}
        warehouses={(warehousesRes.data ?? []).map((w: any) => ({ id: w.id, name: w.name_ar || w.name_en || w.code || w.id }))}
      />
      <section style={card}>
        <h2 style={h2}>الطرفيات المعرّفة</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead><tr><th style={th}>الرمز</th><th style={th}>الاسم</th><th style={th}>الفرع</th><th style={th}>المستودع</th><th style={th}>مفعلة</th><th style={th}>إجراء</th></tr></thead>
            <tbody>
              {(terminalsRes.data ?? []).map((t: any) => (
                <tr key={t.id}>
                  <td style={td}>{t.code}</td><td style={td}>{t.name || "—"}</td>
                  <td style={td}>{branchNames.get(t.branch_id) || "—"}</td><td style={td}>{warehouseNames.get(t.warehouse_id) || "—"}</td>
                  <td style={td}>{t.is_active ? "نعم" : "لا"}</td>
                  <td style={td}>
                    <form action={togglePosTerminalActiveAction}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="next" value={t.is_active ? "false" : "true"} />
                      <button type="submit" style={linkBtn}>{t.is_active ? "تعطيل" : "تفعيل"}</button>
                    </form>
                  </td>
                </tr>
              ))}
              {!terminalsRes.data?.length ? <tr><td style={td} colSpan={6}>لا توجد طرفيات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const linkBtn: React.CSSProperties = { border: 0, background: "transparent", color: "#1f6f43", cursor: "pointer", padding: 0, fontSize: 14 };
