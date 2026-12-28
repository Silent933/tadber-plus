# تَدبير (tadber) — ترتيب التنفيذ المعتمد (Implementation Order)

> وثيقة تنفيذ تشغيلية مختصرة.  
> الحالة: **P1 قيد الإغلاق (RLS مطبق على dev، والتحقق الوظيفي مطلوب)**.

## الترتيب النهائي (من الآن فصاعدًا)

1. **P0 - Foundation Lock** (متبقٍ حسم قرارات نهائية قليلة)
2. **P1 - Core Foundation** (قيد الإغلاق: تحقق RLS/Smoke tests)
3. **P2 - Catalog & Inventory**
4. **P3 - POS Offline + Sync**
5. **P4 - Accounting**
6. **P5 - CRM & Projects**
7. **P6 - HR**
8. **P7 - Notifications & Integrations**
9. **P8 - Storefront** (بعد استقرار التشغيل)
10. **P9 - Hardening/Release/Pilot**

## ما تم إنجازه حتى الآن (ملخص)
- P0: معظم التوثيق/المخططات/العقود/الـUX/الـRBAC/القبول جاهزة.
- P1: Scaffold + Auth/Tenant bootstrap + إعدادات Core + Audit UI + مسودة RLS.
- P1-E: تم تطبيق RLS draft على مشروع Supabase dev (`xamxvqrvcnuhayhfrvjq`) بموافقة صريحة.
- P2: تم تجهيز مسودة تصميم Catalog & Inventory (`docs/P2-CATALOG-INVENTORY-DESIGN-DRAFT.md`) بدون أي migration/DB apply.
- P4-1: قيود يومية مركّبة متوازنة + ميزان مراجعة + كشف حساب تفصيلي محلي (مدير فقط)، بدون تغيير مخطط قاعدة البيانات.

## ما المتبقي لإغلاق P1
- تنفيذ تحقق P1-E الوظيفي (signup/login/CRUD/audit/tenant isolation) — **مؤجل بقرار المستخدم**.
- تسجيل نتائج التحقق وتحديث `P1-BACKLOG.md`.
- تثبيت حدود RBAC الحالية كـ P1 simplification ثم توسيعها لاحقًا حسب `docs/PERMISSIONS-MATRIX.md`.

## قاعدة التنفيذ
- لا DB migrations/RLS/أوامر بيانات بدون موافقة صريحة.
- لا push إلا عند طلب المستخدم.
- بعد كل خطوة: تحديث التوثيق + تحقق + تقرير واضح.
