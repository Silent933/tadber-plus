"use client";

export function PrintButton() {
  return <button type="button" onClick={() => window.print()} style={{ border: 0, borderRadius: 8, padding: "9px 14px", background: "#1f6f43", color: "#fff", cursor: "pointer" }}>طباعة</button>;
}
