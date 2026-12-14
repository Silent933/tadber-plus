# تَدبير (tadber) — P1 Backlog (Core Foundation)

> حالة التحديث: 2026-12-09 (بعد تطبيق RLS draft على dev + تقوية guards).  
> ملاحظة: هذا backlog توثيقي/تنفيذي. لا توجد أوامر DB جديدة في هذه الخطوة.

## الحالة العامة
- [x] P1-A (Repo/Env/Scaffold) — مكتمل مبدئيًا
- [x] P1-B (Auth + Tenant bootstrap + `/me`/`/app`) — مكتمل مبدئيًا
- [x] P1-C (Core settings UI/Actions) — مكتمل مبدئيًا (عملات/صرف يدوي/ضرائب/طرق دفع/تسلسلات)
- [x] P1-D (Users/Roles basic + Audit UI) — مكتمل مبدئيًا (تبسيط P1)
- [~] P1-E (RLS review/apply/verify) — **RLS طُبق على dev بموافقة صريحة**؛ التحقق الوظيفي بعد التطبيق **مطلوب**

## EPIC P1-A: Repo & Environment
- [x] P1-A1 إنشاء هيكل Monorepo (`apps/`, `services/`, `packages/`, `docs/`)
- [x] P1-A2 إعداد tooling أساسي (TypeScript, lint, env example)
- [x] P1-A3 إعداد مسارات/ملفات مشتركة مبدئية (`src/lib/*`)
- [x] P1-A4 إعداد README + تعليمات تشغيل/نشر أولية

**DoD:** الهيكل يبني محليًا (`lint/build`) بدون اتصال DB إلزامي.

## EPIC P1-B: Auth & Tenant Bootstrap
- [x] P1-B1 ربط Supabase Auth (sign up / sign in / sign out)
- [x] P1-B2 صفحة `/me` للسياق الحالي
- [x] P1-B3 Bootstrap tenant/branch/admin user/owner role/base currency
- [x] P1-B4 حماية مسارات app (`/app`, `/onboarding`, `/login`)

**DoD:** مستخدم جديد يستطيع إنشاء شركة والانتقال للوحة. (التحقق النهائي بعد RLS: مطلوب)

## EPIC P1-C: Core Settings
- [x] P1-C1 العملات + سعر الصرف اليدوي
- [x] P1-C2 الضرائب (افتراضيًا غير مفعلة)
- [x] P1-C3 طرق الدفع
- [x] P1-C4 تسلسل المستندات
- [x] P1-C5 Audit log عند تغييرات الإعدادات

**DoD:** CRUD أساسي يعمل مع tenant scope + audit.

## EPIC P1-D: Users/Roles + Audit Visibility
- [x] P1-D1 عرض المستخدمين داخل tenant
- [x] P1-D2 إنشاء دور وربط مستخدم بدور (مع فرع اختياري)
- [x] P1-D3 صفحة سجل التدقيق `/app/audit`
- [~] P1-D4 توسيع RBAC من التبسيط الحالي إلى مصفوفة الصلاحيات الكاملة (`docs/PERMISSIONS-MATRIX.md`)

**DoD الحالي (P1):** Owner/Admin يديران المستخدمين والأدوار؛ Owner/Admin/Manager يديرون إعدادات tenant.

## EPIC P1-E: RLS & Verification (Dev)
- [x] P1-E1 مراجعة مسودة RLS + bootstrap RPC
- [x] P1-E2 تطبيق RLS draft على dev (`xamxvqrvcnuhayhfrvjq`) بموافقة صريحة
- [ ] P1-E3 تحقق وظيفي بعد التطبيق (checklist)
- [ ] P1-E4 تثبيت نتيجة التحقق وتحديث الحالة

### P1-E3 Checklist (يجب تنفيذها على dev)
- [ ] مستخدم جديد: signup -> onboarding (RPC bootstrap_tenant) -> نجاح إنشاء tenant/branch/user/owner role/currency
- [ ] مستخدم موجود: login -> `/app` -> `/me`
- [ ] إعدادات: CRUD (currency, exchange rate, tax, payment method, sequence)
- [ ] Audit: ظهور أحداث create في `/app/audit`
- [ ] عزل Tenant: مستخدم tenant آخر لا يرى بيانات tenant الأول

## مخرجات P1 الحالية (ملفات رئيسية)
- `apps/web-admin/*` (Next.js app)
- `supabase/migrations/202612080001_core_foundation.sql` (مطبق سابقًا)
- `supabase/migrations/202612080002_core_rls_draft.sql` (مطبق على dev)
- `docs/P1-E-RLS-APPLY-CHECKLIST.md`

## المخاطر/النواقص المفتوحة
- التحقق الوظيفي بعد RLS لم يُنفذ بعد.
- RBAC ما زال مبسطًا (ليس صلاحيات دقيقة لكل شاشة/إجراء).
- لا يوجد after-action smoke test آلي (يعتمد على بيئة/بيانات dev).
- ترميز بعض ملفات docs القديمة قد يكون متضررًا (mojibake) ويحتاج تنظيف لاحق.
