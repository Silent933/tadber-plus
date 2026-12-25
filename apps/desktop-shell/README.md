# إكمال P3 (سريع/عملي) — ما الذي يعمل الآن

## يشتغل الآن (محلي)
- حفظ فاتورة POS محليًا في SQLite + Outbox (أوفلاين).
- مزامنة الفواتير المعلقة إلى Supabase عبر `pos_post_sale` (idempotent).
- سحب الكتالوج/المخزون عند الاتصال.
- حزمة Windows (electron-builder) مُهيأة.

## تشغيل للمطور
- `npm install`
- `npm run dev:desktop`

## بناء تثبيت Windows
من `apps/desktop-shell`:
- `npm install`
- `npm run dist:win` (NSIS installer) أو `npm run pack:win` (مجلد unpacked)

> ملاحظة: بناء الحزمة يحتاج تنزيل Electron/binaries وقد يحتاج اتصال إنترنت. الأسرار لا تُضمّن؛ ضعها في `%APPDATA%/Tadber POS/.env.local` أو متغيرات البيئة.
