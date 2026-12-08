# تَدبير (tadber) — P1 Backlog (Core Foundation)

> أول خطة تنفيذ برمجي. هذا backlog للتنفيذ بعد الموافقة.  
> ممنوع migrations/تطبيق SQL على DB بدون موافقة صريحة.

## P1 Epics

### EPIC P1-A: Repo & Environment (بدون DB)
- [ ] P1-A1 إنشاء هيكل Monorepo (`apps/`, `services/`, `packages/`, `docs/`)
- [ ] P1-A2 إعداد tooling أساسي (TypeScript, lint, format, env example)
- [ ] P1-A3 إعداد حزمة shared types/config
- [ ] P1-A4 إعداد README تقني للتشغيل المحلي

**DoD:** المشروع يثبت ويعمل محليًا (skeleton) بدون اتصال DB إجباري.

### EPIC P1-B: Core Domain Contracts
- [ ] P1-B1 تثبيت نماذج Core (Tenant/Branch/User/Role/Permission/Settings)
- [ ] P1-B2 تثبيت أخطاء API الموحدة وresponse envelope
- [ ] P1-B3 تعريف middleware للصلاحيات والسياق (tenant/branch)

**DoD:** العقود مكتوبة ومختبرة بوحدات بسيطة.

### EPIC P1-C: Core Schema Review (SQL DRAFT)
- [ ] P1-C1 مراجعة `docs/P1-CORE-SCHEMA-DRAFT.sql`
- [ ] P1-C2 إضافة RLS policies (مسودة)
- [ ] P1-C3 مراجعة أمنية (least privilege / indexes / constraints)
- [ ] P1-C4 تجهيز rollback plan

**DoD:** SQL جاهز للمراجعة النهائية فقط (لا تنفيذ).

### EPIC P1-D: Auth & Tenant Bootstrap (بعد موافقة DB)
- [ ] P1-D1 ربط Supabase Auth
- [ ] P1-D2 `/me` endpoint
- [ ] P1-D3 bootstrap tenant/branch/admin user
- [ ] P1-D4 تسجيل Audit للأحداث الإدارية

**DoD:** تسجيل دخول + سياق tenant يعمل.

### EPIC P1-E: Settings & RBAC UI/API
- [ ] P1-E1 إدارة العملات وسعر الصرف اليدوي
- [ ] P1-E2 إدارة الضرائب (افتراضي Off) وطرق الدفع
- [ ] P1-E3 إدارة المستخدمين والأدوار
- [ ] P1-E4 حماية الشاشات/الـ endpoints حسب RBAC

**DoD:** سيناريو إعداد سوريا يكتمل.

### EPIC P1-F: Acceptance & Hardening
- [ ] P1-F1 تنفيذ CORE-001..CORE-005
- [ ] P1-F2 تحقق أمني (tenant isolation/RBAC/audit)
- [ ] P1-F3 تقرير مخاطر/ديون تقنية

**DoD:** P1 مقبول للانتقال إلى P2.

## الترتيب التنفيذي داخل P1 (ابدأ هنا)
1. P1-A1..A4
2. P1-B1..B3
3. P1-C1..C4 (مراجعة فقط)
4. توقف لطلب موافقة DB
5. P1-D/E/F

## مخرجات جاهزة الآن (تم)
- [x] ترتيب التنفيذ العام (`docs/IMPLEMENTATION-ORDER.md`)
- [x] خطة P1 تفصيلية (`docs/P1-CORE-FOUNDATION-PLAN.md`)
- [x] مسودة SQL لـ Core (`docs/P1-CORE-SCHEMA-DRAFT.sql`)
- [x] Seed مقترح لسوريا/مستحضرات (`docs/SEED-SYRIA-COSMETICS.md`)