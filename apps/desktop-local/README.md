# Tadber Desktop POS (Local-first) — P3 scaffold

هدف هذا المجلد: تشغيل نقطة البيع محليًا (SQLite) لتقليل ضغط Supabase والعمل بدون إنترنت، مع مزامنة عند الاتصال.

## المكونات
- `apps/desktop-local`: خادم محلي `127.0.0.1:4310` + قاعدة SQLite (`.tadber/pos-local.sqlite`).
- `apps/desktop-pos/public`: واجهة POS محلية خفيفة (HTML/JS).
- `apps/desktop-shell`: غلاف Electron يشغّل الخادم المحلي ويفتح الواجهة.

## الأمان (مهم)
- لا تضع أسرار في الكود. استخدم متغيرات بيئة أو `apps/desktop-local/.env.local` (غير مُلتزم).
- لا تستخدم `SUPABASE_SERVICE_ROLE_KEY` في تطبيق سطح المكتب.
- تسجيل الدخول يستخدم Supabase Auth (JWT) + RLS.

## المتغيرات المطلوبة للمزامنة
- `SUPABASE_URL` (أو `NEXT_PUBLIC_SUPABASE_URL`)
- `SUPABASE_ANON_KEY` (أو `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
- اختياري: `TADBER_DESKTOP_PORT=4310`, `TADBER_DB_PATH=...`

## التشغيل (محلي)
1. `npm install` (من جذر المستودع)
2. نسخ `apps/desktop-local/.env.local.example` إلى `apps/desktop-local/.env.local` وتعبئة القيم (بدون commit).
3. `npm run dev:desktop` (Electron) أو `npm run dev:desktop-local` ثم فتح `http://127.0.0.1:4310`.

## سلوك البيع (v1)
- حفظ الفاتورة يكتب إلى SQLite + Outbox محلي فورًا (يعمل أوفلاين).
- "مزامنة الآن" تدفع أحداث Outbox إلى Supabase عبر RPC `pos_post_sale` (idempotency key = event id) وتحدّث الحالة.
- سحب الكتالوج/المخزون يتم عند الاتصال (delta لاحقًا).
