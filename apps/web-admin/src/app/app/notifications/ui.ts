export const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
export const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
export const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
export const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
export const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
export const muted: React.CSSProperties = { color: "#666", fontSize: 13 };
export const main: React.CSSProperties = { maxWidth: 1180, margin: "40px auto", padding: "0 20px" };
export const backRow: React.CSSProperties = { marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" };
export const link: React.CSSProperties = { color: "#1f6f43" };
export const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", alignItems: "end" };
export const clamp: React.CSSProperties = { maxWidth: "100%", overflowWrap: "anywhere" };

export function displayDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : new Intl.DateTimeFormat("ar", { dateStyle: "medium", timeStyle: value.includes("T") ? "short" : undefined }).format(d);
}

export function maskRecipient(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "-";
  if (text.includes("@")) {
    const [local, domain] = text.split("@");
    return (local ? local.slice(0, 2) : "") + "***@" + (domain ?? "");
  }
  if (text.length <= 8) return text.slice(0, 2) + "***";
  return text.slice(0, 3) + "***" + text.slice(-2);
}

export function statusLabel(value: string): string {
  const map: Record<string, string> = {
    active: "نشط", inactive: "غير نشط",
    queued: "في الطابور", processing: "قيد الإرسال", sent: "تم الإرسال",
    failed: "فاشل", cancelled: "ملغي", delivered: "تم التسليم",
    received: "مستلم", processed: "تمت المعالجة", duplicate: "مكرر",
    whatsapp: "واتساب", email: "بريد إلكتروني", sms: "رسالة نصية", in_app: "داخل التطبيق",
    stub: "تجريبي (بدون إرسال خارجي)", in_app_provider: "داخل التطبيق",
    meta_whatsapp: "واتساب (Meta Cloud API)", resend_email: "بريد (Resend API)",
    twilio_sms: "رسائل (Twilio)", http_webhook: "Webhook HTTP",
  };
  return map[value] ?? value;
}

export function badgeColor(value: string): string {
  if (["active", "sent", "delivered", "processed"].includes(value)) return "#166534";
  if (["failed", "cancelled", "inactive"].includes(value)) return "#b42318";
  if (["queued", "processing", "received", "duplicate"].includes(value)) return "#92400e";
  return "#475569";
}

export function statusCellStyle(value: string): React.CSSProperties {
  return { ...td, color: badgeColor(value), fontWeight: 600, whiteSpace: "nowrap" };
}

export function tableScrollProps(label: string) {
  return {
    tabIndex: 0,
    role: "region" as const,
    "aria-label": label,
    style: { overflowX: "auto" } as React.CSSProperties,
  };
}
