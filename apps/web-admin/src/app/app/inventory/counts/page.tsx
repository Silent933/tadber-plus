import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";
import { Pager } from "@/components/pager";
import { CreateCountForm, AddCountLineForm, SubmitCountButton, ApproveCountButton, CancelCountButton } from "./forms";

export default async function InventoryCountsPage({ searchParams }: { searchParams?: { status?: string; page?: string } }) {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect('/app');
  const supabase = createClient();
  const status = (searchParams?.status ?? '').trim();
  const page = Math.max(1, Number(searchParams?.page) || 1);
  const size = 20;

  let countQuery = supabase.from('inventory_counts')
    .select('id,warehouse_id,status,counted_at,created_at,notes', { count: 'exact' })
    .eq('tenant_id', ctx.profile.tenant_id)
    .order('created_at', { ascending: false })
    .range((page - 1) * size, page * size - 1);
  if (status) countQuery = countQuery.eq('status', status);

  const [{ data: counts, count }, { data: warehouses }, { data: variants }, { data: products }, { data: lines }] = await Promise.all([
    countQuery,
    supabase.from('warehouses').select('id,name_ar,code,is_active').eq('tenant_id', ctx.profile.tenant_id).order('is_default', { ascending: false }).order('name_ar', { ascending: true }).limit(200),
    supabase.from('product_variants').select('id,product_id,name_ar,sku,is_active').eq('tenant_id', ctx.profile.tenant_id).eq('is_active', true).order('created_at', { ascending: false }).limit(300),
    supabase.from('products').select('id,name_ar').eq('tenant_id', ctx.profile.tenant_id).limit(1000),
    supabase.from('inventory_count_lines').select('id,count_id,variant_id,expected_qty,counted_qty,difference_qty,note').eq('tenant_id', ctx.profile.tenant_id).order('created_at', { ascending: false }).limit(300),
  ]);

  const whMap = new Map((warehouses ?? []).map((w:any)=>[w.id, `${w.name_ar}${w.code ? ` (${w.code})` : ''}`]));
  const prodMap = new Map((products ?? []).map((p:any)=>[p.id, p.name_ar]));
  const variantOptions = (variants ?? []).map((v:any)=>({ id:v.id, label:`${v.product_id ? (prodMap.get(v.product_id) || '') : ''}${v.name_ar ? ` - ${v.name_ar}` : ''}${v.sku ? ` [${v.sku}]` : ''}`.trim() || v.id.slice(0,8) }));
  const warehouseOptions = (warehouses ?? []).filter((w:any)=>w.is_active).map((w:any)=>({ id:w.id, label:`${w.name_ar}${w.code ? ` (${w.code})` : ''}` }));
  const linesByCount = new Map<string, any[]>();
  for (const l of (lines ?? []) as any[]) { const arr = linesByCount.get(l.count_id) ?? []; arr.push(l); linesByCount.set(l.count_id, arr); }
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / size));
  const href = (p: number) => `/app/inventory/counts?status=${encodeURIComponent(status)}&page=${p}`;

  return (
    <main style={{ maxWidth: 1300, margin: '40px auto', padding: '0 20px' }}>
      <div style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Link href="/app" style={{ color: '#1f6f43' }}>← لوحة التحكم</Link>
        <Link href="/app/inventory/stock-items" style={{ color: '#1f6f43' }}>أرصدة الأصناف</Link>
        <Link href="/app/inventory/movements" style={{ color: '#1f6f43' }}>حركات المخزون</Link>
        <Link href="/app/inventory/opening-stock-import" style={{ color: "#1f6f43" }}>استيراد افتتاحي CSV</Link>
        <Link href="/app/inventory/transfers" style={{ color: '#1f6f43' }}>التحويلات</Link>
        <Link href="/app/inventory/damage-expiry" style={{ color: "#1f6f43" }}>تالف/منتهي</Link>
      </div>
      <h1 style={{ marginBottom: 8 }}>جرد المخزون</h1>
      <p style={{ marginTop: 0, color: '#666' }}>MVP: إنشاء جرد، إضافة سطور، تسليم، ثم اعتماد (RPC draft) لإنشاء فروقات المخزون.</p>

      {warehouseOptions.length ? <div style={{ marginBottom: 16 }}><CreateCountForm warehouses={warehouseOptions} /></div> : <p style={{ color: '#b42318' }}>أنشئ مستودعًا أولاً.</p>}

      <form method="get" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <select name="status" defaultValue={status} style={input}>
          <option value="">كل الحالات</option>
          <option value="draft">مسودة</option>
          <option value="in_progress">قيد الجرد</option>
          <option value="submitted">مُسلّم</option>
          <option value="approved">معتمد</option>
          <option value="cancelled">ملغي</option>
        </select>
        <button style={btn}>تصفية</button>
      </form>

      <div style={{ display:'grid', gap: 12 }}>
        {(counts ?? []).map((c:any) => {
          const countLines = (linesByCount.get(c.id) ?? []).slice(0, 10);
          return (
            <section key={c.id} style={card}>
              <div style={{ display:'flex', justifyContent:'space-between', gap:12, flexWrap:'wrap', alignItems:'flex-start' }}>
                <div>
                  <div style={{ fontWeight: 700 }}><Link href={`/app/inventory/counts/${c.id}`} style={{ color: '#1f6f43' }}>جرد #{c.id.slice(0,8)}</Link></div>
                  <div style={{ color:'#666', fontSize:13 }}>{whMap.get(c.warehouse_id) ?? c.warehouse_id} • الحالة: {c.status} • {new Date(c.created_at).toLocaleString('en-GB')}</div>
                  {c.notes ? <div style={{ fontSize:13, marginTop:4 }}>{c.notes}</div> : null}
                </div>
                <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                  {!['approved','cancelled','submitted'].includes(String(c.status)) ? <SubmitCountButton countId={c.id} /> : null}
                  {String(c.status) !== 'approved' && String(c.status) !== 'cancelled' ? <ApproveCountButton countId={c.id} idempotencyKey={randomUUID()} /> : null}
                  {String(c.status) !== 'approved' && String(c.status) !== 'cancelled' ? <CancelCountButton countId={c.id} /> : null}
                </div>
              </div>

              {!['approved','cancelled'].includes(String(c.status)) && variantOptions.length ? <AddCountLineForm countId={c.id} variants={variantOptions} /> : null}

              <div style={{ overflowX:'auto', marginTop: 10 }}>
                <table style={table}>
                  <thead><tr><th style={th}>الصنف</th><th style={th}>المتوقع</th><th style={th}>المعدود</th><th style={th}>الفرق</th><th style={th}>ملاحظة</th></tr></thead>
                  <tbody>
                    {countLines.map((l:any) => {
                      const v = (variants ?? []).find((x:any)=>x.id===l.variant_id);
                      const name = v ? `${v.product_id ? (prodMap.get(v.product_id) || '') : ''}${v.name_ar ? ` - ${v.name_ar}` : ''}${v.sku ? ` [${v.sku}]` : ''}` : l.variant_id;
                      return <tr key={l.id}><td style={td}>{name}</td><td style={td}>{String(l.expected_qty)}</td><td style={td}>{l.counted_qty ?? '-'}</td><td style={td}>{l.difference_qty ?? '-'}</td><td style={td}>{l.note ?? '-'}</td></tr>;
                    })}
                    {!countLines.length ? <tr><td style={td} colSpan={5}>لا توجد سطور بعد.</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
        {!counts?.length ? <section style={card}>لا توجد جلسات جرد بعد.</section> : null}
      </div>
      <Pager page={page} totalPages={totalPages} href={href} />
    </main>
  );
}

const input: React.CSSProperties = { border: '1px solid #ccc', borderRadius: 8, padding: '10px 12px', fontSize: 14, background: '#fff' };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: '10px 14px', background: '#1f6f43', color: '#fff', cursor: 'pointer', fontSize: 14 };

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e5e5e0', borderRadius: 12, padding: 16 };
const table: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 14 };
const th: React.CSSProperties = { textAlign: 'right', padding: '8px 6px', borderBottom: '1px solid #ddd', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '8px 6px', borderBottom: '1px solid #f0f0ee', verticalAlign: 'top' };
