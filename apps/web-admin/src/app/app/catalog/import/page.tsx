"use client";

import { useState } from "react";
import { useFormState } from "react-dom";
import { importCsvAction, type ImportState } from "./actions";

const initial: ImportState = {};
const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const input: React.CSSProperties = { border: "1px solid #ccc", borderRadius: 6, padding: "8px 10px", fontSize: 13, width: "100%" };
const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "9px 13px", background: "#1f6f43", color: "#fff", cursor: "pointer", fontSize: 13 };
const ghost: React.CSSProperties = { ...btn, background: "#eee", color: "#333" };
const th: React.CSSProperties = { textAlign: "right", fontSize: 12, padding: "6px", borderBottom: "1px solid #eee" };
const td: React.CSSProperties = { padding: "6px", borderBottom: "1px solid #f3f3f0", fontSize: 12 };

export default function CatalogImportPage() {
  const [state, action] = useFormState<ImportState, FormData>(importCsvAction, initial);
  const [csv, setCsv] = useState("");

  async function onFile(file: File | undefined) {
    if (!file) return;
    setCsv(await file.text());
  }

  return (
    <main style={{ maxWidth: 1200, margin: "40px auto", padding: "0 20px", display: "grid", gap: 16 }}>
      <div>
        <a href="/app/catalog/products" style={{ color: "#1f6f43" }}>← المنتجات</a>
        <h1 style={{ marginBottom: 6 }}>استيراد الكتالوج (CSV)</h1>
        <p style={{ marginTop: 0, color: "#666", fontSize: 13 }}>
          معاينة (Dry-run) قبل الحفظ. الأعمدة: name_ar, name_en, type, category_name, base_unit_code, track_stock, track_batches, is_expirable, default_cost_method, sku, barcode, base_price, price_currency, price_list_name. الحد الأقصى 500 صف.
        </p>
      </div>

      <section style={card}>
        <input type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e.target.files?.[0])} style={{ marginBottom: 10 }} />
        <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={10} placeholder="name_ar,name_en,type,base_unit_code,base_price&#10;شامبو,Shampoo,product,pcs,1500" style={{ ...input, fontFamily: "monospace" }} />
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <form action={action}>
            <input type="hidden" name="csv" value={csv} />
            <input type="hidden" name="mode" value="dry" />
            <button type="submit" style={ghost}>Dry-run (معاينة فقط)</button>
          </form>
          <form action={action}>
            <input type="hidden" name="csv" value={csv} />
            <input type="hidden" name="mode" value="commit" />
            <input type="hidden" name="token" value={state.token ?? ""} />
            <button type="submit" style={btn} disabled={!state.token || Boolean(state.issues?.length)}>حفظ فعلي (Commit)</button>
          </form>
        </div>
        {state.error ? <p style={{ color: "#b42318", fontSize: 13 }}>{state.error}</p> : null}
        {state.committed ? <p style={{ color: "#1f6f43", fontSize: 13 }}>تم الاستيراد: {JSON.stringify(state.result)}</p> : null}
      </section>

      {state.rows?.length ? (
        <section style={card}>
          <h2 style={{ fontSize: 17, marginTop: 0 }}>المعاينة ({state.rows.length} صف)</h2>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>#</th><th style={th}>name_ar</th><th style={th}>type</th><th style={th}>category</th><th style={th}>unit</th><th style={th}>sku</th><th style={th}>price</th></tr></thead>
              <tbody>
                {state.rows.map((r, i) => (
                  <tr key={i}>
                    <td style={td}>{i + 1}</td><td style={td}>{r.name_ar}</td><td style={td}>{r.type || "product"}</td>
                    <td style={td}>{r.category_name || "-"}</td><td style={td}>{r.base_unit_code || "-"}</td>
                    <td style={td}>{r.sku || "-"}</td><td style={td}>{r.base_price || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {state.issues?.length ? (
            <div style={{ marginTop: 10, background: "#fff5f5", borderRadius: 8, padding: 10, fontSize: 12, color: "#b42318" }}>
              {state.issues.map((issue, i) => <div key={i}>{issue}</div>)}
            </div>
          ) : <p style={{ color: "#1f6f43", fontSize: 13 }}>لا توجد أخطاء validate — يمكن الحفظ.</p>}
        </section>
      ) : null}
    </main>
  );
}
