# تَدبير (tadber) — خطوات البناء التالية (Step-by-Step)

> هدف هذا الملف: متابعة البناء بدون قفزات كبيرة.  
> آخر تحديث: 2026-12-09

## تم تنفيذه

### Step 1 — P1-E Apply (Dev) ✅
- تم تطبيق `supabase/migrations/202612080002_core_rls_draft.sql` على مشروع dev `xamxvqrvcnuhayhfrvjq` (بموافقة المستخدم الصريحة).
- نتيجة SQL Editor: `Success. No rows returned`.
- تحقق SQL سريع: جداول Core عليها RLS + دوال bootstrap/helpers موجودة.

### Step 2 — P1 Hardening بعد RLS ✅ (كود/توثيق)
- تقوية guards:
  - Settings: Owner/Admin/Manager
  - Users/Roles admin: Owner/Admin
- تحديث صفحات settings/audit لاستخدام guards أوضح.
- إصلاح نصوص عربية متكسرة في واجهات P1 الأساسية.
- تحديث docs حالة P1/P1-E.

## خطوة حالية (مؤجلة بقرار المستخدم)

### Step 3 — P1-E Functional Verification (Dev) ⏳ (DEFERRED)
تنفيذ يدوي على المشروع dev (لا تغييرات DB):
1. Sign up مستخدم جديد
2. إكمال `/onboarding` (يجب أن ينجح عبر `bootstrap_tenant` RPC)
3. تسجيل دخول مستخدم موجود وفتح `/app` و`/me`
4. CRUD إعدادات: عملة + سعر صرف + ضريبة + طريقة دفع + تسلسل
5. فتح `/app/audit` والتأكد من ظهور الأحداث
6. اختبار عزل tenant (مستخدم من tenant مختلف لا يرى بيانات الآخر)

**ملاحظة:** لا أستطيع إتمام هذا التحقق end-to-end بدون بيئة تشغيل محلية مربوطة بـ Supabase env ومستخدم/بيانات اختبار. (المستخدم طلب تأجيل التحقق مؤقتًا)

## بعد Step 3 (تُنفّذ بالترتيب)

### Step 4 — إغلاق P1 رسميًا (بعد التحقق)
- تسجيل نتائج التحقق في docs
- تحديث `P1-BACKLOG.md` و`IMPLEMENTATION-ORDER.md`
- تجهيز commit (بدون push إلا بطلب المستخدم)

### Step 5 — P2 (Catalog & Inventory) Design Draft ✅ (بدأت)
- تم إنشاء مسودة التصميم: `docs/P2-CATALOG-INVENTORY-DESIGN-DRAFT.md`
- يشمل: النطاق، نموذج البيانات المقترح، قواعد العمل، API/Events/UX/RBAC، خطة migration draft (بدون تنفيذ)، اختبارات قبول، وأسئلة حسم.

### Step 6 — P2 Design Pack (Draft Ready) ✅
- تم تثبيت قرارات المستخدم الإضافية (الرصيد السالب ممنوع افتراضيًا + بدون حد عند الاستثناء، CSV شامل، Storage للصور، bundle pricing = مجموع المكونات).
- تم تجهيز ملفات تصميم P2:
  - `docs/P2-CATALOG-INVENTORY-DESIGN-DRAFT.md` (محدّث)
  - `docs/P2-MIGRATION-DRAFT.sql` (مسودة مراجعة فقط — **لا تُطبق**)
  - `docs/P2-API-CONTRACT-DRAFT.md`
  - `docs/P2-UX-FLOWS-DETAILED.md`

### Step 7 — P2 Implementation Kickoff (API Service Scaffold) ✅
- تم تحويل `services/core` إلى API service فعلي (Node + TypeScript عبر `--experimental-strip-types`، بدون dependencies جديدة).
- تم تنفيذ:
  - `GET /health`، `GET /api/v1/me`، `GET /api/v1/meta/routes`
  - Auth/Supabase JWT context + RBAC مبدئي (Owner/Admin/Manager/Inventory Manager/…)
  - Validation موحدة لكل المسارات (query/body/idempotency) + `X-Request-Id` + `trace_id` في الأخطاء
  - تسجيل كل مسارات P2 (Catalog + Inventory) كعقود/stubs (Writes غالبًا `501`)
- القراءة الفعلية (Read-only) المنفذة الآن:
  - `GET /api/v1/catalog/categories`
  - `GET /api/v1/catalog/products` (+ فلاتر q/category/type/is_active/barcode/sku + pagination)
  - `GET /api/v1/catalog/products/:id` (+ variants مدمجة)
  - `GET /api/v1/catalog/units`
  - `GET /api/v1/catalog/price-lists`
- طبقة DB: `services/core/src/db/supabase-rest.ts` (REST بصلاحية JWT فقط — بدون service role) + `modules/catalog/repository.ts`.
- عند غياب إعداد Supabase: استجابة واضحة `503 DB_NOT_CONFIGURED` (بدون أي migration تلقائي).

### Step 8 — P2 Inventory Read-only + Migration Review Prep ✅
- تم تنفيذ قراءة Inventory (read-only, JWT + RLS) في `services/core`:
  - `GET /api/v1/inventory/warehouses`
  - `GET /api/v1/inventory/stock-items` (+ فلاتر warehouse/variant/q/low_stock/negative + pagination)
  - `GET /api/v1/inventory/stock-items/:variantId/summary` (إجمالي + حسب المستودع)
  - `GET /api/v1/inventory/movements` (+ فلاتر warehouse/variant/type/from/to)
  - `GET /api/v1/inventory/batches` (+ فلاتر warehouse/variant/expiring_in_days/expired)
- تمت إضافة `services/core/src/modules/inventory/repository.ts` وتوسيع smoke checks.
- تم تجهيز checklist مراجعة migration (بدون تطبيق): `docs/P2-MIGRATION-REVIEW-CHECKLIST.md`.

### Step 9 — P2 Migration Apply (Dev) + Real Read Verification (التالي)
- مراجعة نهائية لـ `docs/P2-MIGRATION-DRAFT.sql` + checklist.
- **موافقة صريحة مطلوبة قبل أي migration/RLS apply** على Supabase.
- بعد الموافقة: تطبيق P2 draft على dev ثم تحقق فعلي لقراءات Catalog/Inventory + P1-E verification.
- ثم بدء Writes الأولى (categories/products) عبر RPC/transactions.

### Step 6 — P3 POS Offline + Sync
- جلسة كاشير/بيع/إيصال
- Outbox محلي + مزامنة
- اختبارات offline/conflict

### Step 7+ — P4..P8 ثم Hardening/Release
- P4 Accounting
- P5 CRM/Projects
- P6 HR
- P7 Notifications/Integrations
- P8 Storefront
- P9 Hardening/Pilot/Release

### Step 9.1 -- P2 Catalog slice (local code done)
- Core API: implemented catalog read+basic write endpoints for categories/units/price-lists/products/variants/warehouses, plus barcodes/prices/unit-conversions endpoints (JWT + RLS-aware REST).
- Web Admin: added /app/catalog/categories, /units, /price-lists, /products, /products/[id], /app/inventory/warehouses.
- Product detail page now supports: create variant, add/delete barcode, upsert unit conversion, upsert price.
- Verification (local):
  - `npm run check:core` OK (61 routes)
  - smoke test OK
  - `npm run lint:web` OK
  - `npm run build:web` OK
- Pending (needs DB apply/credentials): apply supabase/migrations/202612090001_p2_catalog_inventory_rls_draft.sql on dev, then run real CRUD smoke with authenticated tenant user.
- Next coding slice: inventory transactional RPCs (opening balance / adjustment / transfer / count) + API endpoints + UI.

### Step 9.2 -- P2 MVP pushed to GitHub (Vercel-linked)
- Pushed local P2 MVP code/docs to 	adberplus/main (commit 4d444d5, repo Silent933/tadber-plus.git).
- Vercel target project responds (/ and /app HTTP 200 after 60s wait).
- Pending before real end-to-end P2 verification: apply P2 SQL drafts on Supabase dev in order (RLS -> RPCs -> count-line uniqueness) after explicit approval + backup confirmation.
- Pending after DB apply: authenticated smoke (catalog CRUD, opening balance, adjustment, transfer complete, count approve, damage/expiry, opening-stock import commit) + P1-E functional verification.

### Step 9.3 -- P2 import/transfer validation hardening (local code done, draft SQL)
- Core API: opening-stock CSV dry-run documents web-admin `sku`/`barcode` mapping while API commit still requires resolved `variant_id`; optional row `warehouse_id` validated as UUID; commit rejects row warehouse mismatches.
- RPC draft: `inventory_import_opening_stock_commit` honors validated row warehouse consistently; `inventory_create_transfer` verifies each line variant belongs to tenant.
- Local verification: `npm run check:core` PASS (63 routes), `npm run lint:web` PASS, `node --check` on modified route PASS, `npm run build:web` PASS.
- Updated 2026-12-17: Supabase dev drafts were applied and verified via SQL Editor; see `docs/P2-EXECUTION-LOG.md` Slice 10. Added `supabase/migrations/202612170001_p2_missing_tables_draft.sql` and fixed a `as $` typo in the RPC draft before apply.
- Still pending: Core API/HTTP authenticated smoke with local env JWT, and manual P1-E onboarding UI verification.


### Step 9.4 -- P2/P3 closure in progress (2026-12-20)
- User applied P2/P3 SQL drafts 0004/0003/0001/0002 on dev (xamxvqrvcnuhayhfrvjq); results reported as Success for all 4 (0001/0002 rerun after fixing missing `set_updated_at()` in draft 0001). Evidence recorded in `docs/P2-EXECUTION-LOG.md` Slice 11.
- Local code verification PASS: check:core (72), lint:web (1 existing warning), tsc --noEmit, build:web (38 routes incl. POS/sync/import/scale-barcode/batches/alerts/translations).
- Vercel stale-deploy gap confirmed: those P2/P3 routes 404 on live but 200 on older routes. Needs commit+push to `tadberplus/main` after smoke verification, then Vercel recheck.
- Closure still blocked on manual authenticated smoke (POS + offline outbox/sync + catalog/inventory/settings flows) and then checklist cleanup in `docs/UX-REMAINING-TASKS.md` based on verified evidence only.

### Step 9.5 — Responsive UI sweep (2026-12-20)
- User priority changed temporarily from the design round to making the app fit all viewport sizes; P2/P3 closure remains pending behind the still-to-be-reapplied corrected POS RPC draft.
- Implemented responsive app shell: 240px fixed sidebar on >900px, off-canvas drawer + backdrop + mobile toggle on <=900px, compact header/content on <=560px.
- Converted fixed `minmax(Npx,1fr)` grids to `minmax(min(100%,Npx),1fr)` across web-admin forms/pages and wrapped wide tables in horizontal scroll containers.
- Local verification PASS: `npm run check:core` (72 routes), `npm run lint:web` (one pre-existing `<img>` warning), `npx tsc --noEmit -p apps/web-admin/tsconfig.json`, `npm run build:web`.
- Browser audit PASS on deployed `tadberplus/main`: all 35 app/auth routes at 375px and 1440px, plus key routes at 360px/414px/768px/1024px/1920px; `document.scrollWidth === clientWidth` and no layout element outside the viewport outside intentional scroll containers.
- Mobile drawer verified: opens, closes via backdrop, and auto-closes after route change. Standard documented in `docs/RESPONSIVE-UI.md`.


### Step 10.1 - P4 Accounting foundation started (2026-12-21, P4-A1)
- Started P4 (Accounting) after P2/P3 smoke evidence. Scope of this slice: foundation only (no SQL applied).
- Added core accounting module scaffold: `services/core/src/modules/accounting/{routes.ts,repository.ts}` + registered in `services/core/src/app.ts` + RBAC helpers in `services/core/src/auth/rbac.ts`.
- Added web-admin accounting pages: `/app/accounting` and `/app/accounting/accounts` (list + create account form/server action) and nav/guards wiring.
- SQL DRAFT ONLY (user must apply manually, then share Results/errors): `supabase/migrations/202612220001_p4_accounting_schema_draft.sql` (accounts/fiscal_periods/journal_entries/journal_lines/vouchers/voucher_lines/accounting_event_inbox + RLS draft).
- Verification: `npm run check:core` PASS (78 routes), `npx tsc --noEmit -p apps/web-admin/tsconfig.json` PASS, `npm run lint:web` PASS (existing next/image warning only), `npm run build:web` PASS.
- Next: user applies SQL draft and shares result; then continue P4-A2 (periods/vouchers/journals CRUD+post RPC) and smoke.
### Step 10.2 - P4-A2 periods/vouchers/journals + RPCs (2026-12-21)
- Code: added /app/accounting/periods, /app/accounting/vouchers, /app/accounting/journals (forms + server actions + lists), nav links in layout, and SQL DRAFT supabase/migrations/202612220002_p4_accounting_rpcs_draft.sql.
- User applied RPC draft manually: "Success. No rows returned" (dev Supabase). No SQL was executed by the agent.
- Authenticated browser smoke PASS on https://tadber-plus.vercel.app (tenant ????, Owner):
  1. Created fiscal period SMOKE-P4A2-2026-12 (2026-12-01..31): appeared as ??????.
  2. Created account 4000 ????? SMOKE (revenue/credit) in addition to 1000 ????? ???? SMOKE from P4-A1.
  3. Receipt voucher SMOKE-V-001, 1500 USD, cash -> revenue: created, status ????, and linked journal appeared in journals list (manual, ????).
  4. Manual balanced journal "??? Smoke P4A2" (cash debit 200 / revenue credit 200): created as ????? -> posted (????) -> reversed; posted reversal "Reversal: ??? Smoke P4A2 - Smoke reversal" (adjustment, ????) appeared. Reversal idempotency path not re-tested.
  5. Created another draft journal, closed SMOKE-P4A2-2026-12 via RPC (status ?????, close action gone), then attempted to post the draft: RPC rejected it (remained ?????). UX gap found: row-level post/reverse/close forms used plain form actions and silently dropped action errors.
- Fix applied after smoke: added client row-action components using useFormState to display error/success inline (journals/journal-row-actions.tsx, periods/period-row-actions.tsx) and updated both pages to use them.
- Local verification after fix: npx tsc --noEmit -p apps/web-admin/tsconfig.json PASS; npm run lint:web PASS (existing <img> warning only); npm run build:web PASS. check:core still 78 routes (no core route changes).
- Residual assumptions: no open period required for posting (MVP); manual journal UI has 4 fixed lines; vouchers are created directly as posted; no journal edit/delete after posting (reversal only).

### Step 10.3 - P4-A2 UI/UX polish (2026-12-21)
- Triggered by a dedicated design-review agent (read-only): screenshots of all 5 accounting pages at 1440x900 and 390x844, plus Material Design bidirectionality / Ant Design table-alert-popconfirm / MDN logical-properties references.
- Applied within P4-A2 scope (no schema/SQL/data changes):
  1. Removed developer-facing text (P4-A2 / RPC / SQL / MVP) from accounting screens; translated breadcrumb segments (accounting, accounts, periods, vouchers, journals) to Arabic.
  2. Journal form: 2-column responsive line cards (1 column <=700px, single-field stack <=560px), live debit/credit totals + balance difference, save disabled until balanced, role=alert/status feedback, LTR direction for codes/currency/dates.
  3. Added AccountingStatusBadge component: colored badges for active/open/posted (green), draft (amber), inactive/closed (gray), void (red), with an explanatory note on closed periods.
  4. Row actions now require confirmation before post/reverse/close; reverse reason is required; reversal rows no longer offer the reverse action.
  5. Added friendlyAccountingError() to translate common RPC messages (closed period, unbalanced, not-authorized, etc.) to Arabic; unknown messages are passed through.
- Commits pushed to tadberplus/main: c920770 (UI polish), 443d6d5 (Arabic RPC errors), after 69ec84e (inline row-action errors).
- Local verification PASS after final code: npx tsc --noEmit -p apps/web-admin/tsconfig.json; npm run lint:web (existing <img> warning only); npm run build:web. npm run check:core unchanged (78 routes).
- Authenticated browser smoke on deployed app PASS: accounting overview contains no developer jargon and all 4 Arabic card labels; breadcrumb reads "لوحة التحكم / المحاسبة / القيود اليومية"; journal form totals update live (100.00/100.00 -> "متوازن — الفرق صفر") and save button becomes enabled; post button shows confirm dialog "ترحيل القيد نهائي..."; accepting it on the closed period displays Arabic inline error "الفترة المالية مغلقة؛ لا يمكن الترحيل عليها." and the draft remains untouched; media-query rules for journal cards are present in deployed CSS.
- Residual gaps: mobile layout verified via CSS rules and pre-change measurements, not a live 390px browser session after this commit; reversal idempotency still untested; generic/unknown RPC errors remain in English.

### Step 10.4 - P4-B reports/auto-posting/advanced close implemented (2026-12-21)
- Started all three P4-B slices in the agreed order: B1 reports, B2 auto-posting, B3 advanced period close. No SQL was executed by the agent; no existing applied migration was edited.
- SQL DRAFT ONLY (user must apply manually in order and share Results/errors):
  1. `supabase/migrations/202612220003_p4_accounting_reports_draft.sql` — read-only RPCs `accounting_trial_balance`, `accounting_general_ledger`, `accounting_income_statement`; posted journals only; tenant + read-role checks; filters date range / period / branch / account.
  2. `supabase/migrations/202612220004_p4_accounting_auto_posting_draft.sql` — `accounting_posting_rules` table + RLS, `accounting_event_inbox.journal_entry_id`, and idempotent `accounting_process_event` (event_id + source_type/source_id, with draft-recovery on retry).
  3. `supabase/migrations/202612220005_p4_accounting_period_close_draft.sql` — `accounting_lock_period` and `accounting_reopen_period` with reason and Owner/Admin-only transitions.
- Web-admin: added `/app/accounting/reports` (tabs, filters, Arabic tables, CSV export via protected `/api/accounting/reports/export`), `/app/accounting/auto-posting` (rules CRUD-lite, event processing form, inbox log), and lock/reopen actions on `/app/accounting/periods` with required reason + confirmation. Navigation/cards/breadcrumbs updated; new RPC error messages translated to Arabic.
- Core: added `runAccountingReport` and `GET /api/v1/accounting/reports/{trial-balance,general-ledger,income-statement}` (`accounting.read` guard); fixed `canCloseAccountingPeriod` to include Accountant (matching docs/SQL) and added `canReopenAccountingPeriod` (Owner/Admin).
- Explicit deviation: event-to-journal `source_type` uses existing allowed value `pos`, not `pos_invoice` from the event-contract doc; changing the old CHECK constraint was avoided. No cost-center tables/UI were added (still ERD-only).
- Auto-posting is immediate/manual-trigger only in this slice: no POS hook and no batch worker yet. Close remains available to accounting roles; lock/reopen are the superior-controlled operations and are recorded in `audit_logs` with a reason.
- Local verification PASS: `npm run check:core` (81 routes, +3), `npm run lint:web` (only pre-existing `<img>` warning), `npm run build:web`, `npx tsc --noEmit -p apps/web-admin/tsconfig.json` (rerun after build; first parallel run raced with `.next/types` regeneration).
- SQL application and authenticated browser smoke were required before closing P4-B; both are recorded below.
- User apply results: drafts 1 and 3 PASS ("Success. No rows returned"). Draft 2 first failed with error 42601 at the inline table constraint; because the file is wrapped in a transaction, none of its objects were created. Fixed by moving that uniqueness rule into a separate `create unique index if not exists`, matching the pattern used by the applied P4-A1 draft. Reapplication of draft 2 then PASS ("Success. No rows returned"); all P4-B SQL is now applied.
- Authenticated browser smoke on deployed `tadberplus/main` PASS (tenant نواة, Owner):
  1. Reports: trial balance showed 1,975.00 debit/credit and "متوازن: نعم"; income statement showed revenue 1,500.00 / net 1,500.00; CSV export returned 200, `text/csv; charset=utf-8`, Arabic headers and attachment filename.
  2. Auto-posting: created rule `pos.invoice.created` (cash debit / revenue credit), processed a 75.00 event with confirmation; inbox showed one processed event, journals showed one posted `pos` entry, and trial balance moved from 1,900.00 to 1,975.00.
  3. Periods: reopened, locked, reopened and closed the smoke period with reasons and confirmations; final state restored to `مغلقة`. Arabic breadcrumbs and status badges rendered correctly.
- Smoke-driven fix committed as `e9c0229`: general-ledger now defaults to the first active account (or shows an Arabic empty-state message), the export route rejects a missing account, CSV numeric cells keep 2 decimals, and the event form accepts an optional `event_id` so duplicate/idempotency handling is reachable from the UI. Also removed developer-facing SQL wording from the report error.
- Post-fix deployed smoke PASS (commit `e9c0229`): optional `event_id` field is present; general ledger defaults to the first active account and renders Arabic rows; CSV numbers keep two decimals.
- Duplicate/idempotency smoke PASS: reprocessing the existing event id `80f04615-...` left the inbox at one processed event, the journals list at one posted `pos` entry, and trial balance at 1,975.00 (no second journal). The Arabic duplicate message can disappear after `revalidatePath`, so verification used the persisted data.
- Responsive smoke PASS at 390x844 on reports, auto-posting and periods: `documentElement.scrollWidth === clientWidth === 390`, no off-screen non-fixed elements, and tables stay inside their `overflowX: auto` containers.
- Residual UX note: inline success messages on period actions (and event processing) can disappear after `revalidatePath`; persisted status/rows update reliably, so this is cosmetic.

### Step 10.5 - P5 CRM & Projects full implementation ready for SQL apply (2026-12-21)
 - User chose the full P5 scope after P4 was closed. No SQL was executed by the agent; the draft must be applied manually and Results/errors shared before P5 can be considered closed.
 - SQL DRAFT ONLY: `supabase/migrations/202612220006_p5_crm_projects_draft.sql` — creates `crm_*` tables with `tenant_id` RLS, default pipeline/stages RPC, lead stage change (with audit activity + duplicate detection), task completion, quote acceptance, idempotent quote-to-invoice conversion, and indexes. Cross-module links are UUID-only (no new FK into accounting/POS); conversion uses idempotency key `crm-quote-<quote_id>`.
 - Core: added `services/core/src/modules/crm/{routes.ts,repository.ts}` with CRM read/write RBAC (`canReadCrm`, `canManageCrm`) and 31 new routes: health, contacts, leads, tasks, activities, appointments, quotes, quote lines, projects, project members/tasks/notes, attachments, event inbox, pipeline ensure, stage move, task complete, quote accept, quote-to-invoice.
 - Web-admin: added `/app/crm` plus contacts/leads/tasks/activities/appointments/quotes/projects/attachments/event-inbox pages; navigation, dashboard link, and Arabic breadcrumb labels wired. Leads use a stage board with per-card stage/status/follow-up/lost-reason form. Quote conversion requires branch + warehouse and all lines linked to a catalog variant; the generated invoice is a draft and does not consume stock.
 - RBAC mapping: Owner/Admin/Manager/Sales can edit CRM; Owner/Admin/Manager/Accountant/Sales/Viewer can read. SQL helper `can_manage_crm` maps the same roles (`Sales` is the CRM User equivalent); Viewer is read-only.
 - Audit: contact/lead/task/activity/quote/attachment/project create, stage change, completion, acceptance and conversion write `audit_logs` with tenant + actor. Inline CRM RPC errors are translated to Arabic; unknown errors pass through.
 - Deviations/docs: `crm_event_inbox` is a read-only landing table for future integration events; no producer/worker was added. Automatic reminders remain in P7. Quote lines may be saved manually, but only lines linked to a variant can be converted to an invoice. No stock movement happens at quote creation or conversion; only the resulting invoice follows the POS flow.
 - Local verification PASS: `npm run check:core` (112 routes, +31), `npm run lint:web` (only pre-existing `<img>` warning), `npm run build:web`, `npx tsc --noEmit -p apps/web-admin/tsconfig.json`.
 - Applied by user (`Success. No rows returned`) and smoke-verified; see Step 10.6 below.

### Step 10.6 - P5 SQL applied and deployed smoke in progress (2026-12-21)
 - User applied `supabase/migrations/202612220006_p5_crm_projects_draft.sql`; result: `Success. No rows returned`. No SQL was executed by the agent.
 - Authenticated smoke (tenant `نواة`, user `عبدالرحمن`, Owner) PASS so far: default pipeline created; contact `SMOKE-CRM-Contact`; lead `SMOKE-CRM-Lead صبغات` created and moved from `جديد` to `تم التواصل`; auto follow-up task completed; WhatsApp activity logged; meeting `SMOKE اجتماع 2` created and listed under appointments; quote `Q-20261221-519705` created with a variant-linked line and accepted; project `SMOKE مشروع الصبغات` created with member, note and linked task; attachment saved; event inbox loaded empty; audit log contains all corresponding `crm.*` actions.
 - Bug found and fixed during smoke: `getCrmOptions()` selected a non-existent `warehouses.name` column, so the quote conversion form showed no warehouses even though the inventory page listed them. It now selects `id,name_ar,name_en,code` and orders by `name_ar`. Local checks PASS after the fix: `npx tsc --noEmit -p apps/web-admin/tsconfig.json`, `npm run lint:web` (only pre-existing `<img>` warning), `npm run build:web`, `git diff --check`.
 - Responsive check at 390x844 PASS on `/app/crm`, `/app/crm/leads`, `/app/crm/quotes`, `/app/crm/projects`, `/app/crm/appointments`, `/app/crm/attachments`: `document.documentElement.scrollWidth` stayed 390; wide tables are contained by `overflowX: auto`.
 - First meeting submit produced a one-off client-side exception with no DB row/audit entry; a retry succeeded, and after redeploy a third meeting (`SMOKE اجتماع 3`) succeeded with no console errors. Treat the first failure as transient; no code change was needed.
 - After redeploy (commit `732ef16`): warehouse options appeared in quote conversion. Quote `Q-20261221-519705` converted to draft invoice `72ffef55...`; a second conversion returned `status=duplicate` with the same invoice id in the audit detail. No second invoice was created. Arabic lost-reason validation verified: selecting `خسارة` without a reason showed `أدخل سبب الخسارة.`; after entering `لم يناسب السعر`, the lead moved to `تم الخسارة`.
 - P5 smoke is complete. Residual P5 gaps: no automatic event-inbox producer/worker, no automatic reminders (P7), and quote lines must be variant-linked before conversion.
 - Design review follow-up (read-only agent + browser screenshots + UX references) applied only low-risk fits: attachment entity is now chosen from existing contacts/leads/quotes/projects instead of pasting a UUID; empty event inbox uses a clear text state; CRM overview shows a ready status instead of the setup button once a pipeline exists. Deferred as larger follow-ups: collapsible add forms, local search/filters, mobile Kanban tabs, quote line builder, and status badges.
 - UX fixes verified after deployment (commit `bb89f13`): overview shows `المسار مُجهّز (1 مسار، 6 مرحلة)`; attachment entity selector switches lists by type and saved a quote-linked attachment successfully; event inbox empty state renders text without an empty table. No browser console errors on `/app/crm`, `/app/crm/attachments`, `/app/crm/event-inbox`.

### Step 11.1 - P6 HR full implementation ready for SQL apply (2026-12-21)
  - After P5 was closed and deployed, the user chose `ابدأ بـ P6 كامل (موصى به)`. No SQL was executed by the agent; the draft must be applied manually and Results/errors shared before P6 can be considered closed.
  - P0-D5 decision fixed for P6: attendance proof is **manual + QR-ready** through `method` (`manual|qr|pin|biometric|device`) plus `device_id`/`source_ref`; a biometric adapter can be added later without a schema change. No fingerprint device integration in this phase.
  - SQL DRAFT ONLY: `supabase/migrations/202612220007_p6_hr_draft.sql` — `hr_*` tables (employees/contracts, shifts/schedules, attendance logs/days, leave types/requests, advances, documents, attendance devices, payroll runs/items, event inbox), all with `tenant_id` RLS and logical isolation in the same Supabase project. Cross-module links (`user_id`, `branch_id`, `event_id`) are UUID-only; no FK into accounting/POS. `hr_sync_attendance_day` recomputes the daily summary from raw logs (single source of truth). RPCs are idempotent: check-in/out, leave request/approve/reject (quota check), payroll generate (one run per tenant+month+branch), approve/post. Posting emits `hr.payroll.posted` into `hr_event_inbox` only — never an accounting journal.
  - Core: added `services/core/src/modules/hr/{routes.ts,repository.ts}` with read/manage/approve/payroll RBAC (`canReadHr`, `canManageHr`, `canApproveHr`, `canManagePayroll`) and HR routes for health + all resources + check-in/out, leave decisions, leave type ensure, and payroll generate/approve/post.
  - Web-admin: added `/app/hr` plus employees, shifts, attendance, leaves, advances, documents, payroll, and event-inbox pages; navigation, dashboard link, Arabic guards (`canViewHr`, `canManageHr`, `canApproveHr`, `canManagePayroll`), forms, friendly Arabic errors, and `audit_logs` on all sensitive actions. Leave approval updates attendance days; payroll generation/approval/posting are restricted to payroll roles; after posting only a reversing action (future) may change a run.
  - RBAC mapping: Owner/Admin/Manager/Accountant/HR Manager/Viewer can read; Owner/Admin/Manager/HR Manager can manage and approve; Owner/Admin/HR Manager can manage payroll. SQL helpers map the same roles (`hr manager`/`hr_manager` normalized). Viewer is read-only.
  - Deviations/gaps: no fingerprint/device producer; `hr_event_inbox` is a landing table only (worker in a later phase); attendance day computation is a simple schedule-based estimate (late/overtime from clock-in vs shift start); payroll uses base salary + overtime share - active advances, with no tax/social-insurance rules yet (configurable taxes remain a later phase); no document upload storage (URL reference only); no batch employee creation UI.
  - Local verification PASS (pre-SQL): `npm run check:core`, `npm run lint:web`, `npm run build:web`, `npx tsc --noEmit -p apps/web-admin/tsconfig.json`, `git diff --check`. Deployed smoke pending manual SQL apply.

### Step 11.2 - P6 SQL applied, deployed smoke PASS, P6 closed (2026-12-22)
  - User applied `supabase/migrations/202612220007_p6_hr_draft.sql`; result: `Success. No rows returned`. No SQL was executed by the agent.
  - Authenticated smoke (tenant `نواة`, user `عبدالرحمن`, Owner; desktop 1440x900 and mobile 390x844) PASS: leave types seeded (3); employee `SMOKE-HR-01` + contract created; shift `SMOKE وردية صباحية` + schedule assigned; QR check-in with `source_ref`, duplicate check-in rejected, check-out recorded; annual leave request created and approved (attendance day updated); two advances created and one settled; document saved; payroll `2026-12` generated, approved and posted; `hr.payroll.posted` present exactly once in `hr_event_inbox`; audit log contains all `hr.*` actions including duplicate attempts.
  - Idempotency confirmed end-to-end: repeated generate created no second run, repeated post wrote an extra audit entry but reused the same `event_id` and created no second inbox event.
  - Design review (read-only agent + browser screenshots + UX references): no horizontal overflow (`scrollWidth == clientWidth == 390`) on `/app/hr`, `/app/hr/employees`, `/app/hr/attendance`, `/app/hr/payroll`; zero console errors. Applied only low-risk fits: `scope="col"` on all HR table headers and an explicit first-of-month hint/title for the payroll month field. Deferred as larger or subjective changes: collapsible add forms, overview card reordering, sticky headers/zebra striping, table search/filter/sort, and unified confirmations for payroll approve.
  - Local verification after review fixes PASS: `npm run check:core`, `npx tsc --noEmit -p apps/web-admin/tsconfig.json`, `npm run lint:web` (only pre-existing `<img>` warning), `npm run build:web`, `git diff --check`.
  - P6 is CLOSED. Residual gaps from Step 11.1 move to later phases (P7 reminders, device/biometric adapter, event worker, tax/social-insurance payroll rules, document uploads, batch employee import).

### Step 9.6 — P2/P3 authenticated browser smoke (2026-12-20/21)
- Count session `96fea34a...` line saved, submitted, approved; stock and ledger verified (+118, main 228 / secondary 10); audit actions verified. Evidence in `docs/P2-EXECUTION-LOG.md` Slice 12.
- Batches and alerts pages load and render correctly with 0 rows; no runtime errors. Gap: no create-batch UI/RPC in current scope (batches are only updated when already present).

### Step 12.1 - P7 Notifications & Integrations full implementation ready for SQL apply (2026-12-22)
  - User chose full P7 (`ابدا فيهم كلهم`: A+B+C). No SQL was executed by the agent; the draft must be applied manually and Results/errors shared before P7 can be considered closed.
  - SQL DRAFT ONLY: `supabase/migrations/202612220008_p7_notifications_draft.sql` — creates `notifications_templates`, `notifications_providers`, `notifications_subscriptions`, `notifications_jobs`, `notifications_logs`, `notifications_webhook_inbox`, `notifications_event_inbox` with `tenant_id` RLS and logical isolation in the same Supabase project. Cross-module links are UUID-only; event consumption never alters CRM/HR/accounting/POS tables (cursor kept in `notifications_event_inbox`). `config_json` rejects/stores non-secret metadata only.
  - RPCs: `notifications_ensure_defaults` (in_app provider + Arabic templates + `inventory.stock.low` subscription), `notifications_enqueue_test`, `notifications_enqueue_from_event` (template `{{var}}` rendering + idempotency `event:<event_id>:<subscription_id>`), `notifications_pull_event_inboxes` (crm/hr/accounting/sent sync_outbox), `notifications_scan_low_stock` (daily idempotent low-stock events from `stock_items.min_qty`), `notifications_claim_pending`, `notifications_mark_job_result` (automatic retry with capped backoff up to `max_attempts` + status log), `notifications_retry_job`, `notifications_capture_webhook` (tenant manager JWT or service_role).
  - Provider adapters (B): `stub`, `in_app`, `meta_whatsapp`, `resend_email`, `twilio_sms`, `http_webhook` in `apps/web-admin/src/lib/notifications/providers.ts` and `services/core/src/modules/notifications/providers.ts`. Real credentials are read from server env only (`META_WHATSAPP_TOKEN`, `META_WHATSAPP_PHONE_NUMBER_ID`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`, `NOTIFICATIONS_WEBHOOK_URL`, `NOTIFICATIONS_WEBHOOK_SECRET`); responses are summarized to safe fields and recipients are masked in UI.
  - Webhook receiver: `POST /api/notifications/webhook` verifies `NOTIFICATIONS_WEBHOOK_TOKEN` (constant-time) and optional HMAC signature (`NOTIFICATIONS_WEBHOOK_HMAC_SECRET`), then calls `notifications_capture_webhook` using server-only `SUPABASE_SERVICE_ROLE_KEY` (never committed/logged). Webhook inbox deduplicates on `(tenant_id, provider_id, provider_message_id)`.
  - Core: added `services/core/src/modules/notifications/{routes.ts,repository.ts,providers.ts}` with RBAC (`canReadNotifications`, `canManageNotifications`) and 25 routes (health, CRUD-lite, defaults, test, event enqueue/pull/scan-low-stock, process, retry, webhook capture).
  - Web-admin: added `/app/notifications` plus templates, providers, subscriptions, jobs, logs, events, webhooks pages; navigation, dashboard link, guards (`canViewNotifications`, `canManageNotifications`), inline Arabic errors, and `audit_logs` on all sensitive actions. UI exposes test enqueue, queue processing, event pull, low-stock scan, retry, and manual webhook capture for verification without external credentials.
  - RBAC mapping: Owner/Admin/Manager/Accountant/Sales/HR Manager/Viewer can read; Owner/Admin/Manager can manage. SQL helpers map the same roles; Viewer is read-only.
  - Deviations/gaps: no background scheduler/cron worker (queue is processed via explicit action/API call; failed jobs auto-retry on subsequent runs up to `max_attempts`); provider webhook signature formats are generic token/HMAC (provider-specific secret rotation and Meta/Twilio signature schemes can be added when real credentials are enabled); automatic event producers from POS/inventory remain manual pull + low-stock scan; device connectors (printer/drawer/barcode/biometric) remain deferred per `docs/DEVICES.md`.
  - Local verification (pre-SQL): `npm run check:core`, `npx tsc --noEmit -p apps/web-admin/tsconfig.json`, `npm run lint:web`, `npm run build:web`, `git diff --check`. Deployed smoke pending manual SQL apply.

### Step 12.2 - P7 SQL applied, deployed smoke PASS, P7 closed (2026-12-22)
  - User applied `supabase/migrations/202612220008_p7_notifications_draft.sql` (final re-apply after two smoke-driven SQL fixes; all results `Success. No rows returned`). Cleanup draft `supabase/migrations/202612220008_p7_notifications_webhook_dedup_draft.sql` removed only duplicated smoke webhook rows before rebuilding the unique index. No SQL was executed by the agent.
  - SQL fixes found during deployed smoke: (1) `notifications_jobs.next_attempt_at` made nullable (`alter ... drop not null`) because success clears it; (2) `notifications_claim_pending` now recovers stale `processing` leases older than 2 minutes; (3) `notifications_webhook_inbox` unique index uses `coalesce(provider_id, zero_uuid)` so webhooks without a provider still deduplicate, and `notifications_capture_webhook` checks for an existing message before insert.
  - App fix: `captureWebhookAction` now logs `audit_logs.entity_id` as the webhook UUID (or null) instead of the non-UUID provider message id, so `notifications.webhook.capture` audit entries are persisted.
  - Authenticated smoke (tenant `نواة`, user `عبدالرحمن`, Owner; desktop and 390x844) PASS: `notifications_ensure_defaults` seeded 5 Arabic templates + in_app provider + `inventory.stock.low` subscription (idempotent); event pull consumed `hr.payroll.posted` + `pos.invoice.created` without touching source inboxes (repeat pull created 0 new events); direct `inventory.stock.low` event rendered `{{product}}/{{warehouse}}/{{qty}}/{{min_qty}}`; low-stock scan ran cleanly (0 items currently below `min_qty`); queue processing sent 3 in_app jobs and wrote status logs; secret-key rejection in provider config PASS; WhatsApp provider without env credentials failed cleanly with masked recipient (`963***56`), auto-retried with backoff (1/3 → 2/3 → 3/3) then `notifications_retry_job` requeued it (0/3); manual webhook capture deduplicated; `notifications.*` audit entries verified.
  - Responsive/console: all 8 P7 pages `scrollWidth == clientWidth == 390` with no console errors.
  - Remaining deferred gaps: no cron/worker scheduler (queue processed on explicit action/API call), automatic POS/inventory event producers, provider-specific webhook signature verification, real external credentials (env-only), device connectors (printer/drawer/barcode/biometric) per `docs/DEVICES.md`.
  - P7 is CLOSED.
- Translations override create -> reload persistence -> delete/revert verified; audit `ui_translation.create/delete` verified.
- POS SQL draft reapplied by user (`Success. No rows returned`). Smoke PASS (Slice 13): shift open, mixed/cash sale + receipt + stock `out`, return + stock `return_in`, Z report after close, outbox queue->sync path. Minor gaps remain: batch-create path missing; real browser-offline outbox test manual; POS success-message persistence.

### 12.3 P7 gap-closure (2026-12-23) — code complete, pending deploy/env smoke
- SQL draft (manual apply): supabase/migrations/202612220009_p7_gap_closure_draft.sql — **applied by user** (Success. No rows returned) after fixing immutable-index issue.
- Added cron/worker endpoint: POST/GET /api/notifications/process (cron secret or manager session) + ercel.json cron every 5 minutes.
- Added automatic system notification events (best-effort, idempotent): pos.sale.completed, pos.return.completed, inventory.adjusted (web actions + core POS routes).
- Webhook hardening: Meta X-Hub-Signature-256 (+ GET verify challenge), Twilio X-Twilio-Signature, legacy token/HMAC kept.
- Device connectors (safe unified channel): /app/settings/device-connectors, POS print/cash-drawer (Web Serial ESC/POS), device endpoints POST /api/integrations/devices/attendance and POST /api/integrations/devices/events (DEVICE_CONNECTOR_TOKEN + service role). Physical biometric/printer bridge still depends on branch device/SDK.
- Local checks passed: 
pm run check:core, 
px tsc --noEmit -p apps/web-admin/tsconfig.json, 
pm run lint:web (existing img warning only), 
pm run build:web, git diff --check.
- Design-review agent applied (RTL back arrow in device-connectors, confirmation/busy guard on cash-drawer button, receipt-print guard in POS); local re-checks passed: tsc, lint:web, build:web, git diff --check.
- Remaining external prerequisites (env/hardware, not code): provider secrets/tokens, SUPABASE_SERVICE_ROLE_KEY, NOTIFICATIONS_CRON_SECRET/CRON_SECRET, DEVICE_CONNECTOR_TOKEN, Twilio/Meta webhook public URL config, and physical printer/biometric bridge device.
### 12.4 P3 Local-first desktop scaffold (2026-12-25) — code started
- Added local-first POS desktop scaffold (Electron + local Node service + SQLite via 
ode:sqlite): pps/desktop-local (API + SQLite outbox/catalog/stock), pps/desktop-pos/public (local POS UI), pps/desktop-shell (Electron shell).
- Local DB path default: .tadber/pos-local.sqlite (ignored by git). No secrets stored in code; sync uses Supabase Auth JWT + RLS (SUPABASE_URL/SUPABASE_ANON_KEY env or pps/desktop-local/.env.local).
- Offline sale flow: save sale -> SQLite + sync_outbox pending; "Sync now" pushes pending sales via pos_post_sale RPC with idempotency key = event id.
- Checks passed: 
pm run check:desktop (desktop-local tests 3/3 + JS syntax checks).
- Windows packaging configured (electron-builder NSIS/portable scripts in pps/desktop-shell; DB stored in userData; env loaded from userData/.env.local). Build command: from pps/desktop-shell run 
pm install then 
pm run dist:win (needs internet/binaries).
- P3 SQL drafts applied manually by user (both Success. No rows returned): 202612180001_p3_pos_schema_rls_draft.sql, 202612180002_p3_pos_rpcs_draft.sql.
- Windows packaging configured (electron-builder NSIS/portable scripts in pps/desktop-shell; DB in userData; env from userData/.env.local). Build on a machine with internet: cd apps/desktop-shell && npm install && npm run dist:win (installer) or 
pm run pack:win (unpacked). This environment could not complete Electron download (ETIMEDOUT), so no .exe artifact was produced here.
- Added local shift open/close + return API + conflicts list/resolve UI + delta cursors for catalog/prices/stock; local->server shift id mapping during sync.
- Still pending for full P3 hardening: full return UI (invoice-line selection from server), secure OS credential storage for session token, signed installer/icon, richer conflict policies, and end-to-end cloud sync smoke with real Supabase env/login.

### Step 11 — Desktop-only installer, signed activation, local accounts & LOG (2026-12-25)
- Built actual Windows one-click installer with Electron 44.13.3 (Node 24 / `node:sqlite`): `apps/desktop-shell/dist/Tadber-POS-Setup-0.0.1.exe` (~120 MB), NSIS `oneClick: true`, excludes `.env*`/`*.sqlite*`/owner keys; verified packaged runtime starts HTTP `127.0.0.1:4399/api/health` and serves UI.
- Website fully shut down via `apps/web-admin/src/middleware.ts` (root `middleware.ts` re-exports for src-app compatibility): every route (including `/`, `/app`, `/login`, `/api/*`) returns HTTP 403 with static Arabic "التطبيق فقط" download page; verified with `next start` + curl on 6 routes. `TADBER_DOWNLOAD_URL` may add a download link.
- Offline signed activation keys (Ed25519): `tools/activation-keys.mjs` (`init`/`create`/`inspect`), owner private key stored outside repo at `%APPDATA%\Tadber POS\owner\activation-private.pem`, public key embedded in `apps/desktop-local/src/activation-public-key.js`; `TDBR1.<payloadB64url>.<sigB64url>` with `kid,tid,plan,max_users,exp,name,iat`.
- Local accounts (`scrypt$salt$hash`, random session tokens, `manager`/`cashier`) and 4-step onboarding: manager → activation key → business config → optional extra users (skippable, later in Settings).
- Activity LOG (`activity_logs`): records actor name/role/action/before/after on all mutations; `/api/audit` and `/api/audit/export` are manager-only (`403` for cashiers); cloud push uses `reason` + `device_info` and `actor_user_id = null` (no misattribution to the manager's cloud account).
- SQL DRAFT ONLY (user applies manually, then shares Results/errors): `supabase/migrations/202612250001_p3_desktop_audit_rls_draft.sql` — cloud `audit_logs` select restricted to Owner/Admin/Manager, append-only insert, with rollback notes. Middleware lockdown alone does not stop direct PostgREST calls, so this RLS draft is required for real cloud LOG protection.
- Checks PASS: `npm run check:desktop` (8/8 tests incl. activation tamper/expiry, setup gating, role guards, manager-only LOG, cloud attribution), `npm run check:core` (164 routes), `npm run lint:web`, `npm run build:web`, `git diff --check`.
- Residual limitations: offline-signed keys cannot be revoked globally without rotating the embedded public key; website static assets under `_next/static` remain reachable (no data); installer is not code-signed; desktop UI OAuth/device integration and full return UI remain for later slices.
- SQL apply result (user, manual): `202612250001_p3_desktop_audit_rls_draft.sql` → `Success. No rows returned`. Audit PASS: policy `audit_logs_select_managers` replaces the only member-wide select policy (`audit_logs_select_member`), `has_tenant_role(uuid,text[])` and all payload columns (`reason`, `device_info`, `before_json`, `after_json`, `actor_user_id`, `branch_id`) match the applied core schema; append-only `revoke update, delete from authenticated` preserves existing select/insert grants and service-role access. No code/draft fix required.

### Step 12 — License manager, signed commands/policy (2026-12-25)
- Added local owner-only license manager: `tools/license-manager/` (`تشغيل-لوحة-المفاتيح.cmd` / `node tools/license-manager/server.mjs` on http://127.0.0.1:4390). Issues activation keys (TDBR1) and signed commands (TDBR2: update/revoke/restore), copies WhatsApp-ready messages, exports signed cloud policy JSON, and keeps records outside repo in `%APPDATA%\Tadber POS\owner\licenses.json` (`.bak` auto-backup).
- Desktop app now imports signed commands offline (`/api/activation/command`) and can check a signed cloud policy URL (`TADBER_LICENSE_POLICY_URL`, `/api/activation/policy/check`; also checked during `/api/sync/run` when configured). Revoked/expired activation blocks POS mutations; manager can still import restore/update command.
- UI fixes from design review (same scope): step indicator no longer shows `5 / 4` on login, activation key is LTR/monospace with paste guidance, config UUIDs moved under optional advanced section, tax fields disabled when tax is off, manager role/log clarity and readable LOG table/cards on small screens, license import/policy controls in Settings.
- Checks PASS: `npm run check:desktop` (9/9), `npm run check:core`, `npm run lint:web`, `npm run build:web`. Packaged smoke: `/api/health`, `/api/setup/state` (`activation_effective`), `/` all 200.