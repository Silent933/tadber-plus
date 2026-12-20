"use client";

import { useEffect, useState } from "react";
import { markOutbox, readOutbox, removeOutboxIds, clearSyncedOutbox, type OutboxEvent } from "@/components/sync/outbox";

const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
const th: React.CSSProperties = { textAlign: "right", fontSize: 12, color: "#666", padding: "6px", borderBottom: "1px solid #eee" };
const td: React.CSSProperties = { padding: "6px", borderBottom: "1px solid #f3f3f0", fontSize: 13 };
const btn: React.CSSProperties = { border: "1px solid #bbb", borderRadius: 8, padding: "6px 10px", background: "#fff", cursor: "pointer", fontSize: 12 };

export default function PosSyncPage() {
  const [events, setEvents] = useState<OutboxEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [online, setOnline] = useState(true);

  function refresh() {
    setEvents(readOutbox());
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
  }
  useEffect(() => {
    refresh();
    window.addEventListener("tadber:outbox-change", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener("tadber:outbox-change", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);

  async function syncNow() {
    const queued = events.filter((e) => e.status !== "synced");
    if (!queued.length || !online) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/pos/sync", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: queued }),
      });
      if (response.ok) {
        markOutbox(queued.map((e) => e.id), "synced");
        setMessage("تمت مزامنة الأحداث.");
      } else {
        markOutbox(queued.map((e) => e.id), "error", `HTTP ${response.status}`);
        setMessage("فشلت المزامنة. راجع حالة التعارض.");
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "تعذر الاتصال.");
    } finally {
      refresh(); setBusy(false);
    }
  }

  const pending = events.filter((e) => e.status !== "synced").length;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>المزامنة وحالة الأحداث</h1>
          <p style={{ margin: "4px 0 0", color: "#666", fontSize: 13 }}>الأحداث المحفوظة محليًا أثناء انقطاع الاتصال تُرسل عند توفر الإنترنت بمعرّف حدث ثابت (idempotent).</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={syncNow} disabled={busy || !online || pending === 0} style={btn}>مزامنة الآن ({pending})</button>
          <button type="button" onClick={() => { clearSyncedOutbox(); refresh(); }} style={btn}>تنظيف المُزامَنة</button>
        </div>
      </div>
      {message ? <p style={{ fontSize: 13, color: "#1f6f43" }}>{message}</p> : null}
      <section style={card}>
        <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={th}>الحدث</th><th style={th}>الكيان</th><th style={th}>الوقت</th><th style={th}>الحالة</th><th style={th}>إجراء</th></tr></thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td style={td}>{e.eventType}</td>
                <td style={td}>{e.entityId.slice(0, 8)}</td>
                <td style={td}>{new Date(e.createdAt).toLocaleString("en-GB")}</td>
                <td style={{ ...td, color: e.status === "error" ? "#b42318" : e.status === "synced" ? "#1f6f43" : "#9a5b00" }}>
                  {e.status}{e.error ? ` — ${e.error}` : ""}
                </td>
                <td style={td}>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" onClick={() => { markOutbox([e.id], "synced"); refresh(); }} style={btn}>حل التعارض/تجاهل</button>
                    <button type="button" onClick={() => { removeOutboxIds([e.id]); refresh(); }} style={btn}>حذف</button>
                  </div>
                </td>
              </tr>
            ))}
            {!events.length ? <tr><td style={td} colSpan={5}>لا توجد أحداث معلّقة.</td></tr> : null}
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
}
