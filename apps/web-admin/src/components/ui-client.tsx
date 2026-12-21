"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { buttonStyle } from "@/components/ui";

export function ConfirmSubmitButton({ children, message, disabled, style }: { children: ReactNode; message: string; disabled?: boolean; style?: React.CSSProperties }) {
  return (
    <button
      type="submit"
      disabled={disabled}
      style={style ?? buttonStyle}
      onClick={(event) => {
        if (!window.confirm(message)) event.preventDefault();
      }}
    >
      {children}
    </button>
  );
}

const segmentLabels: Record<string, string> = {
  app: "لوحة التحكم",
  settings: "الإعدادات",
  catalog: "الكتالوج",
  inventory: "المخزون",
  pos: "نقطة البيع",
  products: "المنتجات",
  categories: "التصنيفات",
  units: "الوحدات",
  "price-lists": "قوائم الأسعار",
  warehouses: "المستودعات",
  "stock-items": "أرصدة الأصناف",
  movements: "حركات المخزون",
  "opening-balance": "الرصيد الافتتاحي",
  "opening-stock-import": "استيراد رصيد افتتاحي",
  adjustments: "تسوية مخزون",
  transfers: "التحويلات",
  counts: "الجرد",
  "damage-expiry": "تالف / منتهي الصلاحية",
  audit: "سجل التدقيق",
  currencies: "العملات",
  taxes: "الضرائب",
  "payment-methods": "طرق الدفع",
  sequences: "التسلسلات",
  "users-roles": "المستخدمون والأدوار",
  translations: "الترجمات",
  accounting: "المحاسبة",
  accounts: "دليل الحسابات",
  periods: "الفترات المالية",
  vouchers: "السندات",
  journals: "القيود اليومية",
  reports: "التقارير المالية",
  "auto-posting": "الترحيل التلقائي",
  crm: "إدارة العملاء",
  contacts: "جهات الاتصال",
  leads: "العملاء المحتملون",
  tasks: "المهام",
  activities: "سجل التواصل",
  appointments: "المواعيد",
  quotes: "عروض الأسعار",
  projects: "المشاريع",
  attachments: "المرفقات",
  "event-inbox": "صندوق الأحداث"
};

export function Breadcrumbs() {
  const pathname = usePathname() || "/app";
  const parts = pathname.split("/").filter(Boolean);
  return (
    <nav aria-label="Breadcrumb" style={{ fontSize: 13, color: "#666", marginBottom: 12 }}>
      <Link href="/app" style={{ color: "#1f6f43", textDecoration: "none" }}>لوحة التحكم</Link>
      {parts.slice(1).map((part, i) => (
        <span key={`${part}-${i}`}> / {segmentLabels[part] ?? decodeURIComponent(part)}</span>
      ))}
    </nav>
  );
}
