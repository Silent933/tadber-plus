export const card: React.CSSProperties = { background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16 };
export const h2: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 18 };
export const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
export const th: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
export const td: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
export const muted: React.CSSProperties = { color: "#666", fontSize: 13 };
export const money: React.CSSProperties = { direction: "ltr", fontVariantNumeric: "tabular-nums" };
export const link: React.CSSProperties = { color: "#1f6f43" };
export const main: React.CSSProperties = { maxWidth: 1180, margin: "40px auto", padding: "0 20px" };
export const backRow: React.CSSProperties = { marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap" };
export const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))", alignItems: "end" };
export const clamp: React.CSSProperties = { maxWidth: "100%", overflowWrap: "anywhere" };

export function displayDate(value: unknown): string {
  if (typeof value !== "string" || !value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : new Intl.DateTimeFormat("ar", { dateStyle: "medium", timeStyle: value.includes("T") ? "short" : undefined }).format(d);
}

export function statusLabel(value: string): string {
  const map: Record<string, string> = {
    active: "نشط", inactive: "غير نشط", terminated: "منتهي الخدمة", ended: "منتهي", cancelled: "ملغي",
    present: "حاضر", absent: "غائب", leave: "إجازة", partial: "جزئي",
    valid: "صالح", suspect: "مشبوه", approved: "معتمد",
    pending: "قيد الانتظار", rejected: "مرفوض",
    draft: "مسودة", reviewed: "قيد المراجعة", paid: "تم الصرف", void: "ملغي",
    manual: "يدوي", qr: "QR", pin: "PIN", biometric: "بصمة", device: "جهاز", nfc: "NFC",
    permanent: "دائم", temporary: "مؤقت", probation: "تحت التجربة", contractor: "متعاقد",
    settled: "مسدّد", received: "مستلم", processed: "تمت المعالجة", failed: "فاشل", duplicate: "مكرر",
  };
  return map[value] ?? value;
}

export function badgeColor(value: string): string {
  if (["active", "present", "approved", "paid", "valid", "processed", "settled"].includes(value)) return "#166534";
  if (["terminated", "absent", "rejected", "cancelled", "failed", "void"].includes(value)) return "#b42318";
  if (["pending", "draft", "partial", "suspect", "inactive"].includes(value)) return "#92400e";
  return "#475569";
}
