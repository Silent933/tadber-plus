import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canViewAudit } from "@/lib/guards";
import { applyAuditFilters, parseAuditFilters } from "@/lib/audit-query";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function AuditPage({ searchParams }: { searchParams?: SearchParams }) {
  const ctx = await requireAuthedContext();
  if (!canViewAudit(ctx)) redirect("/app");
  const supabase = createClient();
  const filters = parseAuditFilters(searchParams ?? {});
  const columns = "id, action, entity_type, entity_id, actor_user_id, reason, before_json, after_json, created_at";

  let query = applyAuditFilters(
    supabase.from("audit_logs").select(columns, { count: "exact" })
      .eq("tenant_id", ctx.profile.tenant_id)
      .order("created_at", { ascending: false }),
    filters,
  );
  const from = (filters.page - 1) * filters.pageSize;
  query = query.range(from, from + filters.pageSize - 1);
  const { data: logs, count, error } = await query;

  const { data: actionRows } = await supabase.from("audit_logs")
    .select("action").eq("tenant_id", ctx.profile.tenant_id).order("action", { ascending: true }).limit(500);
  const actions = Array.from(new Set((actionRows ?? []).map((r) => r.action)));

  const totalPages = Math.max(1, Math.ceil((count ?? 0) / filters.pageSize));
  const hrefFor = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams();
    const merged = { q: filters.q, action: filters.action, entity_type: filters.entityType, actor: filters.actor, from: filters.from, to: filters.to, page: filters.page, page_size: filters.pageSize, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v !== "" && v != null) p.set(k, String(v));
    return `/app/audit?${p.toString()}`;
  };
  const exportHref = hrefFor({ page: 1, page_size: 100 }).replace("/app/audit?", "/api/audit/export?");

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>← العودة للإعدادات</Link></div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ marginBottom: 8 }}>سجل التدقيق</h1>
          <p style={{ marginTop: 0, color: "#666" }}>فلاتر وترقيم وتصدير CSV لمراجعة من فعل ماذا ومتى. النطاق محصور بالمستأجر عبر RLS.</p>
        </div>
        <a href={exportHref} style={btn}>تصدير CSV</a>
      </div>

      <form method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", marginBottom: 16 }}>
        <label style={label}>بحث بالإجراء
          <input name="q" defaultValue={filters.q} style={input} placeholder="pos.sale.post" />
        </label>
        <label style={label}>الإجراء
          <select name="action" defaultValue={filters.action} style={input}>
            <option value="">الكل</option>
            {actions.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label style={label}>نوع الكيان
          <input name="entity_type" defaultValue={filters.entityType} style={input} placeholder="sales_invoice" />
        </label>
        <label style={label}>من
          <input type="date" name="from" defaultValue={filters.from.slice(0, 10)} style={input} />
        </label>
        <label style={label}>إلى
          <input type="date" name="to" defaultValue={filters.to.slice(0, 10)} style={input} />
        </label>
        <button style={btn}>تصفية</button>
        <Link href="/app/audit" style={{ ...btn, background: "#eee", color: "#333", textDecoration: "none" }}>إعادة تعيين</Link>
      </form>

      {error ? <p style={{ color: "#b42318", fontSize: 13 }}>{error.message}</p> : null}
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
              {(logs ?? []).map((log: any) => (
                <tr key={log.id}>
                  <td style={td}>{new Date(log.created_at).toLocaleString("en-GB")}</td>
                  <td style={td}>{log.action}</td>
                  <td style={td}>{log.entity_type}</td>
                  <td style={td}><code>{log.entity_id?.slice(0, 8) ?? "-"}</code></td>
                  <td style={td}><code>{log.actor_user_id?.slice(0, 8) ?? "-"}</code></td>
                  <td style={td}>
                    <details>
                      <summary>عرض</summary>
                      <pre style={pre}>{JSON.stringify({ before: log.before_json, after: log.after_json, reason: log.reason }, null, 2)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
              {!logs?.length ? <tr><td style={td} colSpan={6}>لا توجد سجلات مطابقة.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontSize: 13 }}>
        <span>الصفحة {filters.page} من {totalPages} — {count ?? 0} سجل</span>
        <Link href={hrefFor({ page: Math.max(1, filters.page - 1) })} style={{ ...btn, background: filters.page <= 1 ? "#ddd" : "#1f6f43", color: "#fff", textDecoration: "none" }}>السابق</Link>
        <Link href={hrefFor({ page: Math.min(totalPages, filters.page + 1) })} style={{ ...btn, background: filters.page >= totalPages ? "#ddd" : "#1f6f43", color: "#fff", textDecoration: "none" }}>التالي</Link>
      </div>
    </main>
  );
}

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };
const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
const pre: React.CSSProperties = { margin: "8px 0 0", whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 12 };
const label: React.CSSProperties = { display: "grid", gap: 5, fontSize: 13 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "7px 8px", fontSize: 13, minWidth: 150 };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "9px 13px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 13 };
