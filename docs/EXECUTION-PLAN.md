# تَدبير (tadber) — خطة التنفيذ المرتبة (Master Execution Plan)

> **الحالة:** توثيق تنفيذي (لا كود/لا DB migrations).  
> **القاعدة:** كل مرحلة تبدأ بخطة صغيرة + تحقق + تقرير. لا تنفيذ DB بدون موافقة صريحة.

## 1) ترتيب خطط التنفيذ (من الأولى إلى الأخيرة)

| الترتيب | الخطة | لماذا الآن؟ | المخرج الأساسي | بوابة الانتقال |
|---:|---|---|---|---|
| 1 | **P0 - إقفال التأسيس** | تثبيت القرارات قبل أي بناء | قرارات مثبتة + وثائق مكتملة | لا قرارات مفتوحة حرجة |
| 2 | **P1 - Core Foundation** | كل الخدمات تعتمد على الهوية/الإعدادات/الصلاحيات | Core DB schema + Auth/RBAC/Settings | تسجيل دخول + شركة/فرع + صلاحيات + Audit |
| 3 | **P2 - Catalog & Inventory** | POS يحتاج كتالوج ومخزون | Products/Variants/Stock/Batches | صنف/باركود/صلاحية/جرد يعمل |
| 4 | **P3 - POS Offline + Sync** | القيمة التشغيلية الأولى للمحل | POS محلي + Outbox/Sync | بيع أوفلاين ثم مزامنة بدون تكرار |
| 5 | **P4 - Accounting** | تسجيل الأثر المالي الرسمي | قيود/سندات/تقارير | ميزان متوازن + تقارير أساسية |
| 6 | **P5 - CRM & Projects** | مطلوب ضمن v1 لإدارة العملاء والمتابعة | Leads/Tasks/Quotes/Projects | Lead -> متابعة -> عرض سعر |
| 7 | **P6 - HR** | تشغيل الموظفين والدوام والرواتب | Employees/Attendance/Payroll | حضور + مسير رواتب مبسط |
| 8 | **P7 - Notifications & Integrations** | ربط الأحداث بالقنوات والأجهزة | قوالب/طوابير/موصلات | إشعار حدث + سجل إرسال |
| 9 | **P8 - Storefront** | مرحلة لاحقة بعد استقرار التشغيل | متجر/طلبات/مزامنة دلتا | طلب متجر يصل ويؤثر على المخزون بأمان |

## 2) ما الذي ننفذه الآن (الترتيب العملي)

### الآن (Sprint 0 - Design Lock)
- [x] تجميع المتطلبات والمراجع (Wakeed + قرارات المالك).
- [x] إعداد ERD/API/UX/RBAC/Acceptance.
- [ ] حسم قرارات P0 المتبقية (عزل Supabase النهائي، طرق الدفع المحلية النهائية، اسم EN التسويقي).
- [ ] تجهيز حزمة "جاهز للبرمجة" لـ P1.

### التالي مباشرة (Sprint 1 - P1 Core Foundation)
1. اعتماد هيكل المستودع (monorepo/apps/services/packages).
2. إعداد مشروع Supabase للـ Core (بعد موافقة) + مفاتيح بيئة.
3. تصميم/مراجعة migration الأولى لـ Core (بعد موافقة صريحة).
4. تنفيذ Auth + Tenant/Branch + RBAC + Settings + Audit.
5. اختبارات قبول P1 (CORE-001..005).

## 3) تعريف "أول خطة" (المطلوب البدء بها)

**الخطة الأولى للتنفيذ البرمجي = P1 Core Foundation**.

سبب الترتيب:
- بدون Core لا يوجد tenant/user/role/settings آمن.
- بدون Settings لا توجد عملات/صرف/ضرائب/طرق دفع صحيحة.
- بدون Audit/RBAC لا يجوز بناء POS/Accounting على أساس غير آمن.

> ملاحظة: P0 توثيقيًا شبه مكتمل؛ المتبقي قرارات تأكيد نهائية صغيرة.

## 4) خطة تنفيذ P1 (تفصيل سريع)

### النطاق
- Core only: Auth, Tenants, Branches, Users, Roles, Permissions, Settings, Audit.
- خارج النطاق: POS sale flow، inventory movements، accounting posting.

### المهام
- **P1-01** تصميم نموذج البيانات Core النهائي (مراجعة ERD).
- **P1-02** تعريف عقود API Core (`/me`, settings, users/roles).
- **P1-03** إعداد skeleton المشروع (web + desktop + mobile shell أو حسب القرار).
- **P1-04** تنفيذ Auth/Session.
- **P1-05** تنفيذ RBAC middleware/policy.
- **P1-06** تنفيذ Settings (currencies/rates/taxes/payment methods).
- **P1-07** تنفيذ Audit log.
- **P1-08** اختبارات القبول والأمان.

### المخرجات
- `core` service/app جاهز.
- migrations موثقة ومعتمدة.
- شاشة إعدادات أولية.
- مصفوفة صلاحيات مطبقة فعليًا على endpoints الأساسية.

## 5) مسار الإصدارات (Release Track)

| الإصدار | المحتوى | الهدف |
|---|---|---|
| v0.1-alpha | P1 + P2 | إعداد وتشغيل الكتالوج والمخزون |
| v0.2-alpha | P3 | POS أوفلاين + مزامنة |
| v0.3-beta | P4 | محاسبة أساسية وتقارير |
| v0.4-beta | P5 + P6 | CRM/Projects + HR |
| v1.0-rc | P7 (+ hardening) | إشعارات وتكاملات واستقرار |
| v1.1 | P8 | Storefront |

## 6) المخاطر العامة + التحكم

| خطر | تحكم |
|---|---|
| توسع نطاق v1 | Feature flags + التزام ببوابة كل مرحلة |
| تعارض مزامنة POS | Outbox/Inbox/Idempotency + اختبارات P0 |
| أخطاء محاسبية | ledger append-only + اختبارات توازن |
| تسرب صلاحيات | RBAC server-side + tenant isolation + audit |
| استهلاك موارد | delta sync + batching + local DB |

## 7) قرار البدء الآن
- **ابدأ بـ P1 Core Foundation** بعد تأكيد قرارات P0 المتبقية.  
- لا يتم إنشاء DB/migrations أو تشغيل أوامر تمس بيانات حقيقية قبل موافقة صريحة.