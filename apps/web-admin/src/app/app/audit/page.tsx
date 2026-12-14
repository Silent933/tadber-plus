import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAudit } from "@/lib/guards";

export default async function AuditPage() {
  const ctx = await requireAuthedContext();
  if (!canViewAudit(ctx)) redirect("/app");
  const supabase = createClient();

  const { data: logs } = await supabase
    .from("audit_logs")
    .select("id, action, entity_type, entity_id, actor_user_id, reason, before_json, after_json, created_at")
    .eq("tenant_id", ctx.profile.tenant_id)
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>سجل التدقيق</h1>
      <p style={{ marginTop: 0, color: "#666" }}>آخر 50 عملية (P1). سيُربط لاحقًا بصلاحيات أدق وفلترة.</p>
      <section style={card}>
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>الوقت</th>
                <th style={th}>الإجراء</th>
                <th style={th}>الكيان</th>
                <th style={th}>المعرف</th>
                <th style={th}>المستخدم</th>
                <th style={th}>تفاصيل</th>
              </tr>
            </thead>
            <tbody>
              {(logs ?? []).map((log) => (
                <tr key={log.id}>
                  <td style={td}>{new Date(log.created_at).toLocaleString("en-GB")}</td>
                  <td style={td}>{log.action}</td>
                  <td style={td}>{log.entity_type}</td>
                  <td style={td}><code>{log.entity_id ?? "-"}</code></td>
                  <td style={td}><code>{log.actor_user_id ?? "-"}</code></td>
                  <td style={td}>
                    <details>
                      <summary>عرض</summary>
                      <pre style={pre}>{JSON.stringify({ before: log.before_json, after: log.after_json, reason: log.reason }, null, 2)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
              {!logs?.length ? <tr><td style={td} colSpan={6}>لا توجد سجلات بعد.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const pre: React.CSSProperties = { margin: "8px 0 0", whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 12 };
