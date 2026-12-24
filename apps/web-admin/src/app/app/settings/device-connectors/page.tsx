import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAuthedContext, canManageSettings } from "@/lib/guards";

export default async function DeviceConnectorsPage() {
  const ctx = await requireAuthedContext();
  if (!canManageSettings(ctx)) redirect("/app");
  return (
    <main style={{ maxWidth: 980, margin: "40px auto", padding: "0 20px" }}>
      <div style={{ marginBottom: 16 }}><Link href="/app/settings" style={{ color: "#1f6f43" }}>→ الرجوع للإعدادات</Link></div>
      <h1 style={{ marginBottom: 8 }}>موصلات الأجهزة</h1>
      <p style={{ marginTop: 0, color: "#666" }}>إعدادات/واجهات ربط الطابعة ودرج النقد والباركود/QR والبصمة. الأسرار توضع في متغيرات البيئة فقط.</p>
      <section style={{ background: "#fff", border: "1px solid #e5e5e0", borderRadius: 12, padding: 16, display: "grid", gap: 10 }}>
        <div><strong>الطابعة/درج النقد:</strong> من نقطة البيع استخدم الطباعة (Browser print) وفتح الدرج عبر أمر ESC/POS عند توفر جسر محلي/وكيل طابعة.</div>
        <div><strong>الباركود:</strong> ماسح USB يعمل كلوحة مفاتيح (حقل البحث في POS). كاميرا/QR متاحة من شاشة الحضور.</div>
        <div><strong>البصمة/QR حضور:</strong> endpoint موثّق بالخادم <code dir="ltr">/api/integrations/devices/attendance</code> (يتطلب <code dir="ltr">DEVICE_CONNECTOR_TOKEN</code> + <code dir="ltr">SUPABASE_SERVICE_ROLE_KEY</code>).</div>
        <div><strong>أحداث أجهزة عامة:</strong> <code dir="ltr">/api/integrations/devices/events</code> لتسجيل الطباعة/فتح الدرج/مسح الباركود لأغراض التدقيق.</div>
        <p style={{ margin: 0, color: "#8a5a00", fontSize: 13 }}>ملاحظة: الربط المادي مع جهاز بصمة محدد يحتاج تعريف/SDK الجهاز على جهاز الفرع؛ هذه الواجهة توفّر القناة الآمنة الموحّدة داخل تدبير.</p>
      </section>
    </main>
  );
}
