import type { ReactNode } from "react";

export function Card({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
  return <section style={{ background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, ...style }}>{children}</section>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", marginBottom: 18, flexWrap: "wrap" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24 }}>{title}</h1>
        {subtitle ? <p style={{ margin: "6px 0 0", color: "#666" }}>{subtitle}</p> : null}
      </div>
      {actions ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div> : null}
    </header>
  );
}

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return (
    <div style={{ padding: 24, textAlign: "center", color: "#666", background: "#fafaf8", border: "1px dashed #ddd", borderRadius: 10 }}>
      <p style={{ margin: 0 }}>{message}</p>
      {action ? <div style={{ marginTop: 12 }}>{action}</div> : null}
    </div>
  );
}

export function StatusPill({ tone, children }: { tone: "success" | "warning" | "danger" | "neutral"; children: ReactNode }) {
  const colors: Record<string, { bg: string; fg: string }> = {
    success: { bg: "#e8f5ee", fg: "#1f6f43" },
    warning: { bg: "#fff4e5", fg: "#9a5b00" },
    danger: { bg: "#fdecea", fg: "#a61b1b" },
    neutral: { bg: "#f0f0ee", fg: "#555" }
  };
  const c = colors[tone];
  return <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 999, background: c.bg, color: c.fg, fontSize: 12 }}>{children}</span>;
}

export function Notice({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  const colors: Record<string, string> = { error: "#a61b1b", success: "#1f6f43", info: "#333" };
  return <p style={{ color: colors[tone], fontWeight: 600, margin: "10px 0" }}>{children}</p>;
}

export const tableStyle: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 14 };
export const thStyle: React.CSSProperties = { textAlign: "right", padding: "8px 6px", borderBottom: "1px solid #ddd", whiteSpace: "nowrap" };
export const tdStyle: React.CSSProperties = { padding: "8px 6px", borderBottom: "1px solid #f0f0ee", verticalAlign: "top" };
export const inputStyle: React.CSSProperties = { padding: "7px 9px", border: "1px solid #ccc", borderRadius: 7, background: "#fff", minWidth: 0 };
export const buttonStyle: React.CSSProperties = { border: "1px solid #bbb", background: "#fff", borderRadius: 8, padding: "7px 11px", cursor: "pointer" };
export const primaryButtonStyle: React.CSSProperties = { border: "1px solid #1f6f43", background: "#1f6f43", color: "#fff", borderRadius: 8, padding: "7px 11px", cursor: "pointer" };
