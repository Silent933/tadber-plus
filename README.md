# تَدبير (tadber) — Monorepo Skeleton (P1-A)

> تم إنشاء الهيكل كبداية تنفيذ P1 (بدون DB migrations منفذة).  
> هذا skeleton للتطوير المحلي الأولي فقط.

## الهيكل
- `apps/web-admin` — واجهة إدارة (Next.js + TypeScript)
- `services/core` — خدمة النواة (API/Domain) - placeholder
- `packages/shared-types` — أنواع مشتركة
- `supabase/migrations` — ملفات ترحيل SQL (مراجعة قبل التنفيذ)
- `supabase/seed` — بيانات تهيئة أولية (اختياري)

## قواعد مهمة
- لا تضع أسرار في الملفات. استخدم `.env.local` (غير مُلتزم).
- لا تنفذ migrations على قاعدة بيانات بدون موافقة صريحة.
- التوكنات تُستخدم كمتغير بيئة مؤقت في terminal فقط.

## تشغيل web-admin (بعد تثبيت الحزم)
```bash
cd apps/web-admin
npm install
npm run dev
```

## Supabase (عند الموافقة فقط)
- راجع `supabase/migrations/202612080001_core_foundation.sql`
- خذ نسخة احتياطية
- نفّذ فقط على بيئة dev/fresh بعد موافقة صريحة
