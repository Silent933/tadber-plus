import type { CSSProperties } from "react";

type Tone = "ok" | "warn" | "muted" | "danger" | "neutral";
const map: Record<string, { label: string; tone: Tone }> = {
  active: { label: "نشط", tone: "ok" },
  inactive: { label: "موقوف", tone: "muted" },
  open: { label: "مفتوحة", tone: "ok" },
  closed: { label: "مغلقة", tone: "muted" },
  locked: { label: "مقفلة", tone: "muted" },
  posted: { label: "مرحل", tone: "ok" },
  draft: { label: "مسودة", tone: "warn" },
  void: { label: "ملغي", tone: "danger" }
};

const tones: Record<Tone, CSSProperties> = {
  ok: { background: "#e7f5ed", color: "#166534", borderColor: "#b7e0c6" },
  warn: { background: "#fff5e6", color: "#915b06", borderColor: "#f3d39b" },
  muted: { background: "#f1f2f0", color: "#5f6460", borderColor: "#dcdedb" },
  danger: { background: "#fdecea", color: "#a4262c", borderColor: "#f3c2bd" },
  neutral: { background: "#f4f6f4", color: "#444", borderColor: "#ddd" }
};

export function AccountingStatusBadge({ value }: { value: string }) {
  const item = map[value] ?? { label: value, tone: "neutral" as Tone };
  const tone = tones[item.tone];
  return <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 999, border: "1px solid", fontSize: 12, whiteSpace: "nowrap", ...tone }}>{item.label}</span>;
}
