"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Item = { id: string; name: string; price: number; currency_code?: string; barcode?: string; sku?: string; available_qty?: number; image_url?: string };
type CartLine = { id: string; name: string; price: number; qty: number; available_qty?: number; barcode?: string; sku?: string };

function money(n: number) { return Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

export default function StorePage() {
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [report, setReport] = useState<any>(null);

  const deepLinkHandled = useRef(false);
  const barcodeAdded = useRef(false);

  async function load(query?: string, barcode?: string, keepMessage = false) {
    setLoading(true); if (!keepMessage) setMsg(null);
    try {
      const p = new URLSearchParams();
      if (barcode) p.set("barcode", barcode);
      else if (query) p.set("q", query);
      const res = await fetch("/api/store/catalog?" + p.toString(), { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || data.error || "تعذر تحميل المنتجات");
      setItems(data.items || []);
      if (barcode && (data.items || []).length === 1 && !barcodeAdded.current) {
        barcodeAdded.current = true;
        addToCart(data.items[0]);
      }
    } catch (e: any) { setMsg(e.message || "خطأ"); }
    finally { setLoading(false); }
  }

  async function loadReport() {
    try { const r = await fetch("/api/store/reports", { cache: "no-store" }); const d = await r.json(); if (d.ok) setReport(d.report); } catch {}
  }

  useEffect(() => {
    if (deepLinkHandled.current) return;
    deepLinkHandled.current = true;
    const barcode = (new URLSearchParams(window.location.search).get("barcode") || "").trim();
    if (barcode) { setQ(barcode); load(undefined, barcode); }
    else load();
    loadReport();
  }, []);

  function addToCart(item: Item) {
    setCart((prev) => {
      const ex = prev.find((x) => x.id === item.id);
      const nextQty = (ex?.qty || 0) + 1;
      const avail = Number(item.available_qty ?? 999999);
      if (nextQty > avail) { setMsg("الكمية المطلوبة غير متوفرة بالمخزون."); return prev; }
      if (ex) return prev.map((x) => x.id === item.id ? { ...x, qty: nextQty } : x);
      return [...prev, { id: item.id, name: item.name, price: Number(item.price || 0), qty: 1, available_qty: item.available_qty, barcode: item.barcode, sku: item.sku }];
    });
  }
  function setQty(id: string, qty: number) {
    setCart((prev) => prev.map((x) => x.id === id ? { ...x, qty: Math.max(1, Math.min(qty, Number(x.available_qty ?? 999999))) } : x));
  }
  function removeLine(id: string) { setCart((prev) => prev.filter((x) => x.id !== id)); }

  const total = useMemo(() => cart.reduce((s, l) => s + l.qty * l.price, 0), [cart]);
  const currency = items[0]?.currency_code || "SYP";

  async function submitOrder() {
    setMsg(null);
    if (!cart.length) return setMsg("السلة فارغة.");
    if (!name.trim() || !phone.trim()) return setMsg("الاسم ورقم الهاتف مطلوبان.");
    setSubmitting(true);
    try {
      const idem = (crypto?.randomUUID?.() || ("web_" + Date.now()));
      const res = await fetch("/api/store/orders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotency_key: idem,
          currency_code: currency,
          customer: { name, phone, address },
          note,
          lines: cart.map((l) => ({ variant_id: l.id, qty: l.qty, barcode: l.barcode, sku: l.sku })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || data.error || "تعذر إرسال الطلب");
      setMsg("تم استلام الطلب ✓ رقم: " + (data.order?.id || "").slice(0, 8) + " — سيتم التواصل معك للتأكيد.");
      setCart([]); setNote(""); load(q, undefined, true); loadReport();
    } catch (e: any) { setMsg(e.message || "فشل إرسال الطلب"); }
    finally { setSubmitting(false); }
  }

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: 16, fontFamily: "Tahoma, Arial, sans-serif" }}>
      <header style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <div>
          <h1 style={{ margin: 0, color: "#1f6f43" }}>متجر تدبير</h1>
          <div style={{ color: "#666", fontSize: 13 }}>طلب سريع وخفيف — يتم تأكيد التوفر تلقائياً قبل إنشاء الطلب.</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <a href="/" style={{ color: "#1f6f43" }}>الرئيسية</a>
        </div>
      </header>

      <section style={{ background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 12, marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم / SKU / باركود" style={{ flex: 1, minWidth: 220, padding: 10, borderRadius: 8, border: "1px solid #ccc" }} />
          <button onClick={() => load(q)} style={{ padding: "10px 14px", borderRadius: 8, border: 0, background: "#1f6f43", color: "#fff" }}>بحث</button>
          <button onClick={() => { const b = prompt("أدخل/الصق الباركود (أو استخدم قارئ QR الذي يكتب الباركود):"); if (b) { setQ(b); load(undefined, b.trim()); } }} style={{ padding: "10px 14px", borderRadius: 8, border: "1px solid #ccc", background: "#fff" }}>مسح/إدخال باركود</button>
        </div>
        <div style={{ fontSize: 12, color: "#777", marginTop: 8 }}>نصيحة QR: اجعل رمز QR يحوي رابط <code>/store?barcode=...</code> أو الباركود نفسه؛ الإدخال اليدوي متاح دائماً.</div>
        {msg && <div style={{ marginTop: 8, padding: 10, borderRadius: 8, background: "#f7f7f5", border: "1px solid #e5e5e0" }}>{msg}</div>}
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 12 }}>
        <section style={{ background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 12 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>المنتجات {loading ? "..." : ""}</h2>
          <div style={{ display: "grid", gap: 8 }}>
            {items.map((it) => {
              const avail = Number(it.available_qty ?? 0);
              return (
                <div key={it.id} style={{ border: "1px solid #eee", borderRadius: 10, padding: 10, display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{it.name}</div>
                    <div style={{ fontSize: 12, color: "#666" }}>{it.sku || ""} {it.barcode ? " | " + it.barcode : ""}</div>
                    <div style={{ fontSize: 13 }}>{money(it.price)} {it.currency_code || currency} — <span style={{ color: avail > 0 ? "#1f6f43" : "#b00020" }}>{avail > 0 ? ("متوفر: " + avail) : "غير متوفر"}</span></div>
                  </div>
                  <button disabled={avail <= 0} onClick={() => addToCart(it)} style={{ padding: "10px 14px", minHeight: 40, borderRadius: 8, border: 0, background: avail > 0 ? "#1f6f43" : "#ccc", color: "#fff" }}>إضافة</button>
                </div>
              );
            })}
            {!items.length && !loading && <div style={{ color: "#777" }}>لا توجد منتجات منشورة حالياً. اطلب من المحل نشر الكتالوج من تطبيق Tadber POS.</div>}
          </div>
        </section>

        <section style={{ background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 12 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>سلة الطلب</h2>
          <div style={{ display: "grid", gap: 8 }}>
            {cart.map((l) => (
              <div key={l.id} style={{ border: "1px solid #eee", borderRadius: 10, padding: 10, display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{l.name}</div>
                  <div style={{ fontSize: 12, color: "#666" }}>{money(l.price)} × </div>
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input type="number" min={1} max={l.available_qty ?? 999999} value={l.qty} onChange={(e) => setQty(l.id, Number(e.target.value || 1))} style={{ width: 72, padding: 6 }} />
                  <div style={{ minWidth: 70, textAlign: "left" }}>{money(l.qty * l.price)}</div>
                  <button onClick={() => removeLine(l.id)} style={{ padding: "8px 10px", minHeight: 36 }}>حذف</button>
                </div>
              </div>
            ))}
            {!cart.length && <div style={{ color: "#777" }}>السلة فارغة.</div>}
          </div>
          <div style={{ marginTop: 10, fontWeight: 700 }}>الإجمالي: {money(total)} {currency}</div>
          <hr style={{ margin: "12px 0", border: 0, borderTop: "1px solid #eee" }} />
          <div style={{ display: "grid", gap: 8 }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم *" style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }} />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم الهاتف *" style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }} />
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="العنوان (اختياري)" style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }} />
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }} />
            <button disabled={submitting} onClick={submitOrder} style={{ padding: "12px 14px", borderRadius: 8, border: 0, background: "#1f6f43", color: "#fff", fontWeight: 700 }}>
              {submitting ? "جارٍ الإرسال..." : "إرسال الطلب (تأكيد التوفر تلقائياً)"}
            </button>
            <div style={{ fontSize: 12, color: "#777" }}>يتم رفض الطلب تلقائياً إذا تغير المخزون (لا يمكن طلب صنف غير متوفر).</div>
          </div>
        </section>
      </div>

      <section style={{ background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 12, marginTop: 12 }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>ملخص تقارير (منشور من التطبيق)</h2>
        {!report && <div style={{ color: "#777" }}>لا يوجد ملخص منشور بعد. يمكن للمدير نشره من تطبيق Tadber POS بزر "نشر للويب".</div>}
        {report && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 }}>
            {[
              ["إجمالي المبيعات", money(report.kpis?.gross_sales) + " " + (report.currency_code || "")],
              ["عدد الفواتير", report.kpis?.sales_count ?? 0],
              ["نواقص المخزون", report.kpis?.low_stock_count ?? 0],
              ["قيمة المخزون", money(report.kpis?.stock_value_sell)],
              ["اتساق التقارير", report.consistency?.ok ? "سليم ✓" : "تحقق"],
            ].map(([k,v]) => (
              <div key={String(k)} style={{ border: "1px solid #eee", borderRadius: 10, padding: 10 }}>
                <div style={{ fontSize: 12, color: "#666" }}>{k}</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{String(v)}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
