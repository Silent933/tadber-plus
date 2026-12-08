# تَدبير (tadber) — خطة P1 التفصيلية: Core Foundation (الخطة الأولى للتنفيذ البرمجي)

> **الأولوية:** الأولى بعد P0.  
> **الحالة:** جاهزة للتنفيذ بعد الموافقة على بدء البرمجة.  
> **ممنوع بدون موافقة صريحة:** أي DB migration/إنشاء جداول على بيانات حقيقية/أوامر تمس بيئة إنتاج.

## 1) الهدف
بناء نواة آمنة قابلة للتوسع: هوية + مستأجر/فروع + صلاحيات + إعدادات دولية + تدقيق.

## 2) لماذا P1 أولاً
- POS/Inventory/Accounting/HR/CRM تعتمد جميعها على `tenant_id`, `user_id`, `roles`, `settings`.
- بدون RBAC/Audit سيصبح أي تنفيذ لاحق خطرًا.
- إعدادات العملة/الصرف اليدوي/الضرائب/طرق الدفع مطلوبة للسوق الأول (سوريا/مستحضرات تجميل).

## 3) النطاق (In Scope)

### 3.1 الوحدات
- Auth/Session (Supabase Auth مبدئيًا).
- Tenant bootstrap (شركة، فرع، مستودع افتراضي، نقطة بيع افتراضية).
- Users & Roles & Permissions (RBAC).
- Settings: اللغة، العملات، أسعار الصرف اليدوية، الضرائب، طرق الدفع، سلاسل الترقيم.
- Audit log.
- Feature flags أساسية.

### 3.2 خارج النطاق (Out of Scope)
- شاشة بيع POS كاملة.
- حركات مخزون فعلية.
- قيود محاسبية تلقائية.
- تكامل بصمة/QR فعلي (فقط إعدادات/تصميم).

## 4) المعمارية والتنفيذ (مقترح)

### 4.1 هيكل المستودع (مقترح)
```text
/apps
  /web-admin        (لوحة إدارة/إعدادات)
  /desktop-pos      (لاحقًا ضمن P3؛ shell فقط عند الحاجة)
  /mobile           (لاحقًا)
/services
  /core             (API + domain)
/packages
  /shared-types
  /shared-config
  /ui
/docs
```

### 4.2 قاعدة البيانات (Core DB)
- تطبيق جداول Core من `docs/ERD-CORE-POS-INVENTORY.md` (قسم Core).
- RLS policies حسب `tenant_id`.
- جداول أساسية: `tenants, branches, users, roles, permissions, role_permissions, user_roles, currencies, exchange_rates, taxes, payment_methods, sequences, audit_logs`.

### 4.3 واجهات API (v1)
- `GET /me`
- `GET/PUT /settings/profile`
- `GET/POST/PATCH /settings/currencies`
- `GET/POST /settings/exchange-rates` (يدوي)
- `GET/POST/PATCH /settings/taxes`
- `GET/POST/PATCH /settings/payment-methods`
- `GET/POST/PATCH /admin/users`
- `GET/POST/PATCH /admin/roles`

## 5) خطوات التنفيذ (مرتبة)

| خطوة | المهمة | المخرج | تحقق |
|---:|---|---|---|
| P1-01 | تثبيت قرارات P0 الحرجة | قرار عزل Supabase + طرق دفع أولية | تحديث docs |
| P1-02 | إنشاء هيكل المشروع | monorepo skeleton | build/install محلي |
| P1-03 | إعداد env/config (بدون أسرار داخل الكود) | `.env.example` + docs | مراجعة عدم وجود secrets |
| P1-04 | تصميم migration Core (SQL) | migration files مراجعة | SQL review |
| P1-05 | **(موافقة مطلوبة)** تطبيق migration على بيئة dev | schema جاهز | استعلام تحقق |
| P1-06 | تنفيذ Auth + `/me` | جلسة مستخدم تعمل | اختبار تسجيل دخول |
| P1-07 | تنفيذ RBAC | حماية endpoints/UI | اختبارات صلاحيات |
| P1-08 | تنفيذ Settings (عملات/صرف/ضرائب/دفع) | شاشات + API | سيناريو إعداد سوريا |
| P1-09 | تنفيذ Audit log | تتبع قبل/بعد | CORE-005 |
| P1-10 | اختبارات قبول P1 | تقرير pass/fail | CORE-001..005 |

## 6) سيناريو قبول P1 (Definition of Done)

- [ ] مدير ينشئ tenant + branch + user + role.
- [ ] تفعيل `SYP` و`USD` وإدخال سعر صرف يدوي بتاريخ.
- [ ] الضرائب Off افتراضيًا ويمكن إنشاء ضريبة مفعلة/معطلة.
- [ ] إضافة طريقة دفع `شام كاش` (configurable).
- [ ] مستخدم بدون صلاحية لا يستطيع تعديل الإعدادات.
- [ ] أي تعديل إعداد حساس يُسجل في Audit log.

## 7) المخاطر والتحكم

| خطر | تأثير | تحكم |
|---|---|---|
| تطبيق migration قبل المراجعة | كسر بيانات/هيكل | موافقة صريحة + SQL review + backup |
| خلط صلاحيات | تسرب وصول | RBAC server-side + tests |
| تضخم الإعدادات | تعقيد UX | وضع مبسط + قيم افتراضية |
| الأسرار في الكود | خطر أمني | `.env` + secret manager + review |

## 8) ما أحتاجه منك قبل البدء البرمجي (موافقة صريحة)

1. الموافقة على **إنشاء هيكل مشروع كود** داخل هذا المجلد (بدون DB).  
2. الموافقة على اختيار stack أولي (اقتراح: Web Admin بـ Next.js/TypeScript + Supabase client، وCore API بنفس stack أو Supabase Edge/Node service).  
3. الموافقة لاحقًا (منفصلة) على تنفيذ migrations على بيئة Supabase dev.

## 9) أمر البدء المقترح بعد موافقتك
- "ابدأ P1-02 وP1-03 فقط (بدون DB)".