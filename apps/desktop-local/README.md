# Tadber Desktop POS (Local-first)

خادم محلي `127.0.0.1:4310` + SQLite لتشغيل POS بدون إنترنت، مع مزامنة تدريجية عند الاتصال.

## المكونات
- `apps/desktop-local`: الخادم المحلي، الحسابات، التنشيط، سجل العمليات، والمزامنة.
- `apps/desktop-pos/public`: واجهة POS ومعالج الإعداد ولوحة المدير.
- `apps/desktop-shell`: غلاف Electron / ملف تثبيت Windows.

## الأمان (مهم)
- لا أسرار في الكود أو الحزمة. لا تستخدم `SUPABASE_SERVICE_ROLE_KEY` في تطبيق سطح المكتب.
- المزامنة السحابية تستخدم Supabase Auth (JWT) + RLS فقط، ويربطها المدير من «الإعدادات ← ربط السحابة».
- كلمات مرور الحسابات المحلية تُخزّن بـ `scrypt` مع ملح عشوائي، والجلسات برموز عشوائية.
- المفتاح الخاص لتوقيع مفاتيح التنشيط يبقى خارج المستودع (`%APPDATA%\Tadber POS\owner\activation-private.pem`)؛ المفتاح العام مضمّن في `src/activation-public-key.js`.

## المتغيرات الاختيارية للمزامنة
- `SUPABASE_URL` (أو `NEXT_PUBLIC_SUPABASE_URL`)
- `SUPABASE_ANON_KEY` (أو `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
- `TADBER_DESKTOP_PORT=4310`, `TADBER_DB_PATH=...`, `TADBER_DEVICE_ID=...`, `TADBER_DOWNLOAD_URL` (لصفحة الموقع المغلق)

## حالة الإعداد (`/api/setup/state`)
`needs_manager` → `needs_activation` → `needs_config` → `needs_extra_users` (قابل للتخطّي) → `ready`

## سجل العمليات (LOG)
- `activity_logs` محليًا مع `actor_name`, `actor_role`, `action`, `before_json`, `after_json`.
- `/api/audit` و`/api/audit/export` للمدير فقط؛ الكاشير يحصل على `403`.
- `/api/sync/push-logs` يدفع السجل غير المتزامن إلى `audit_logs` السحابية باسم الفاعل في `reason` و`device_info` وبـ `actor_user_id = null` لتجنب إسناد عمل الكاشير للمدير.

## التشغيل والتحقق (مطور)
1. `npm install` من جذر المستودع.
2. `npm run dev:desktop-local` ثم فتح `http://127.0.0.1:4310`، أو `npm run dev:desktop` لـ Electron.
3. `npm run check:desktop` — اختبارات التنشيط/الحسابات/الصلاحيات/LOG/المزامنة.

## مسارات API الرئيسية
- Setup: `/api/setup/manager`, `/activate`, `/config`, `/extra-users`
- الحسابات: `/api/auth/login`, `/logout`, `/me`, `/api/users` (مدير للقراءة/الكتابة)
- LOG: `/api/audit`, `/api/audit/export`, `/api/audit/client-event`
- POS: `/api/catalog/search`, `/api/stock`, `/api/sales`, `/api/returns`, `/api/shifts/open|close`
- المزامنة: `/api/sync/status`, `/pull-catalog`, `/pull-stock`, `/push`, `/run`, `/push-logs`, `/api/conflicts`
