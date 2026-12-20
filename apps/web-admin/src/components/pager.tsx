import Link from "next/link";

export function Pager({ page, totalPages, href }: { page: number; totalPages: number; href: (p: number) => string }) {
  const btn: React.CSSProperties = { border: 0, borderRadius: 8, padding: "8px 12px", background: "#1f6f43", color: "#fff", textDecoration: "none", fontSize: 13 };
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontSize: 13 }}>
      <span>صفحة {page} من {totalPages}</span>
      <Link href={href(Math.max(1, page - 1))} style={{ ...btn, background: page <= 1 ? "#ddd" : "#1f6f43" }}>السابق</Link>
      <Link href={href(Math.min(totalPages, page + 1))} style={{ ...btn, background: page >= totalPages ? "#ddd" : "#1f6f43" }}>التالي</Link>
    </div>
  );
}
