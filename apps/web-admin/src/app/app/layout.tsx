import Link from "next/link";
import type { ReactNode } from "react";
import { requireAuthedContext, canManageCatalog, canManageInventory, canManageSettings, canUsePos, canViewAudit, canViewAccounting, canViewCrm, canViewHr, canViewNotifications } from "@/lib/guards";
import { getLocale } from "@/lib/locale";
import { loadTenantTranslations, makeTranslator } from "@/lib/db-translations";
import { setLocaleAction } from "@/app/app/locale-actions";
import { signOutAction } from "@/app/login/actions";
import { Breadcrumbs } from "@/components/ui-client";
import { SyncStatusBadge } from "@/components/sync/sync-status";
import { buttonStyle } from "@/components/ui";
import { MobileNavControls } from "@/components/mobile-nav-controls";

type NavItem = { href: string; label: string };

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireAuthedContext();
  const locale = getLocale();
  const overrides = await loadTenantTranslations(ctx.profile.tenant_id, locale);
  const t = makeTranslator(locale, overrides);

  const groups: { title: string; items: NavItem[] }[] = [
    { title: t("dashboard"), items: [{ href: "/app", label: t("dashboard") }] },
    ...(canUsePos(ctx)
      ? [{ title: t("pos"), items: [
          { href: "/app/pos", label: t("pos") },
          { href: "/app/pos/sync", label: t("sync") },
          ...(canManageSettings(ctx) ? [{ href: "/app/settings/pos-terminals", label: t("posTerminals") }] : [])
        ] }]
      : []),
    ...(canManageCatalog(ctx)
      ? [{
          title: t("catalog"),
          items: [
            { href: "/app/catalog/products", label: t("products") },
            { href: "/app/catalog/categories", label: t("categories") },
            { href: "/app/catalog/units", label: t("units") },
            { href: "/app/catalog/price-lists", label: t("priceLists") },
            { href: "/app/catalog/scale-barcode-rules", label: locale === "ar" ? "قواعد باركود الميزان" : "Scale barcode rules" }
          ]
        }]
      : []),
    ...(canManageInventory(ctx)
      ? [{
          title: t("inventory"),
          items: [
            { href: "/app/inventory/warehouses", label: t("warehouses") },
            { href: "/app/inventory/stock-items", label: t("stockItems") },
            { href: "/app/inventory/movements", label: t("movements") },
            { href: "/app/inventory/opening-balance", label: t("openingBalance") },
            { href: "/app/inventory/opening-stock-import", label: t("openingImport") },
            { href: "/app/inventory/adjustments", label: t("adjustments") },
            { href: "/app/inventory/transfers", label: t("transfers") },
            { href: "/app/inventory/counts", label: t("counts") },
            { href: "/app/inventory/batches", label: locale === "ar" ? "الدفعات/الصلاحية" : "Batches/Expiry" },
            { href: "/app/inventory/alerts", label: locale === "ar" ? "التنبيهات" : "Alerts" }
          ]
        }]
      : []),
    ...(canManageSettings(ctx)
      ? [{ title: t("settings"), items: [{ href: "/app/settings", label: t("settings") }, { href: "/app/settings/translations", label: locale === "ar" ? "الترجمات" : "Translations" }] }]
      : []),
    ...(canViewAccounting(ctx)
      ? [{
          title: locale === "ar" ? "المحاسبة" : "Accounting",
          items: [
            { href: "/app/accounting", label: locale === "ar" ? "نظرة عامة" : "Overview" },
            { href: "/app/accounting/accounts", label: locale === "ar" ? "دليل الحسابات" : "Chart of accounts" },
            { href: "/app/accounting/periods", label: locale === "ar" ? "الفترات المالية" : "Fiscal periods" },
            { href: "/app/accounting/vouchers", label: locale === "ar" ? "السندات" : "Vouchers" },
            { href: "/app/accounting/journals", label: locale === "ar" ? "القيود اليومية" : "Journal entries" },
            { href: "/app/accounting/reports", label: locale === "ar" ? "التقارير المالية" : "Financial reports" },
            { href: "/app/accounting/auto-posting", label: locale === "ar" ? "الترحيل التلقائي" : "Auto posting" }
          ]
        }]
      : []),
    ...(canViewCrm(ctx)
      ? [{
          title: locale === "ar" ? "إدارة العملاء" : "CRM & Projects",
          items: [
            { href: "/app/crm", label: locale === "ar" ? "نظرة عامة" : "Overview" },
            { href: "/app/crm/leads", label: locale === "ar" ? "العملاء المحتملون" : "Leads" },
            { href: "/app/crm/contacts", label: locale === "ar" ? "جهات الاتصال" : "Contacts" },
            { href: "/app/crm/tasks", label: locale === "ar" ? "المهام" : "Tasks" },
            { href: "/app/crm/activities", label: locale === "ar" ? "سجل التواصل" : "Activity log" },
            { href: "/app/crm/appointments", label: locale === "ar" ? "المواعيد" : "Appointments" },
            { href: "/app/crm/quotes", label: locale === "ar" ? "عروض الأسعار" : "Quotes" },
            { href: "/app/crm/projects", label: locale === "ar" ? "المشاريع" : "Projects" },
            { href: "/app/crm/attachments", label: locale === "ar" ? "المرفقات" : "Attachments" },
            { href: "/app/crm/event-inbox", label: locale === "ar" ? "صندوق الأحداث" : "Event inbox" }
          ]
        }]
      : []),
    ...(canViewHr(ctx)
      ? [{
          title: locale === "ar" ? "الموارد البشرية" : "HR",
          items: [
            { href: "/app/hr", label: locale === "ar" ? "نظرة عامة" : "Overview" },
            { href: "/app/hr/employees", label: locale === "ar" ? "الموظفون والعقود" : "Employees & contracts" },
            { href: "/app/hr/shifts", label: locale === "ar" ? "الورديات والجداول" : "Shifts & schedules" },
            { href: "/app/hr/attendance", label: locale === "ar" ? "الحضور والانصراف" : "Attendance" },
            { href: "/app/hr/leaves", label: locale === "ar" ? "الإجازات" : "Leaves" },
            { href: "/app/hr/advances", label: locale === "ar" ? "السلف" : "Advances" },
            { href: "/app/hr/documents", label: locale === "ar" ? "المستندات" : "Documents" },
            { href: "/app/hr/payroll", label: locale === "ar" ? "مسير الرواتب" : "Payroll" },
            { href: "/app/hr/event-inbox", label: locale === "ar" ? "صندوق الأحداث" : "Event inbox" }
          ]
        }]
      : []),
    ...(canViewNotifications(ctx)
      ? [{
          title: locale === "ar" ? "التنبيهات والتكاملات" : "Notifications",
          items: [
            { href: "/app/notifications", label: locale === "ar" ? "نظرة عامة" : "Overview" },
            { href: "/app/notifications/templates", label: locale === "ar" ? "القوالب" : "Templates" },
            { href: "/app/notifications/providers", label: locale === "ar" ? "مزودو الإرسال" : "Providers" },
            { href: "/app/notifications/subscriptions", label: locale === "ar" ? "الاشتراكات بالأحداث" : "Subscriptions" },
            { href: "/app/notifications/jobs", label: locale === "ar" ? "طابور الإرسال" : "Job queue" },
            { href: "/app/notifications/logs", label: locale === "ar" ? "سجل الإرسال" : "Delivery logs" },
            { href: "/app/notifications/events", label: locale === "ar" ? "الأحداث والمزامنة" : "Events & sync" },
            { href: "/app/notifications/webhooks", label: locale === "ar" ? "Webhooks" : "Webhooks" }
          ]
        }]
      : []),
    ...(canViewAudit(ctx) ? [{ title: t("audit"), items: [{ href: "/app/audit", label: t("audit") }] }] : [])
  ];

  return (
    <div id="app-shell" className="app-shell">
      <aside className="app-sidebar" style={{ background: "#173f2b", color: "#fff", padding: "18px 14px", display: "flex", flexDirection: "column", gap: 18 }}>
        <div>
          <Link href="/app" style={{ color: "#fff", fontSize: 22, fontWeight: 700, textDecoration: "none" }}>{t("appTitle")}</Link>
          <p style={{ margin: "4px 0 0", fontSize: 12, opacity: 0.75 }}>{ctx.tenant?.name_ar ?? ctx.profile.tenant_id}</p>
        </div>
        <nav style={{ display: "flex", flexDirection: "column", gap: 16, overflowY: "auto" }}>
          {groups.map((group) => (
            <div key={group.title}>
              <p style={{ margin: "0 0 6px", fontSize: 11, letterSpacing: 0.4, opacity: 0.6 }}>{group.title}</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {group.items.map((item) => (
                  <Link key={item.href} href={item.href} style={{ color: "#fff", textDecoration: "none", padding: "7px 9px", borderRadius: 7, fontSize: 13, background: "rgba(255,255,255,0.06)" }}>{item.label}</Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
          <form action={setLocaleAction} style={{ display: "flex", gap: 6 }}>
            <select name="locale" defaultValue={locale} style={{ flex: 1, padding: 6, borderRadius: 6 }}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
            <button type="submit" style={{ ...buttonStyle, color: "#fff", borderColor: "#fff", background: "transparent", padding: "6px 9px" }}>{t("language")}</button>
          </form>
          <form action={signOutAction}>
            <button type="submit" style={{ ...buttonStyle, width: "100%", color: "#fff", borderColor: "#fff", background: "transparent" }}>{t("signOut")}</button>
          </form>
        </div>
      </aside>

      <div className="app-main-col">
        <header className="app-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 22px", background: "#fff", borderBottom: "1px solid #e5e5e0" }}>
          <MobileNavControls />
          <div className="app-user" style={{ fontWeight: 600 }}>
            {ctx.profile.full_name} <span style={{ color: "#666", fontWeight: 400 }}>({ctx.memberships.map((m) => m.role_name).join("، ") || "-"})</span>
          </div>
          <SyncStatusBadge />
        </header>
        <main className="app-content" style={{ padding: "18px 22px 40px" }}>
          <Breadcrumbs />
          {children}
        </main>
      </div>
    </div>
  );
}
