# P1-E RLS Apply Checklist (DEV / FRESH ONLY)

> **Status:** Draft prepared, NOT applied.  
> **Requires explicit user approval before any DB/RLS command.**

## Scope
- Apply Core RLS policies + helper functions + `public.bootstrap_tenant(...)` RPC from:
  - `supabase/migrations/202612080002_core_rls_draft.sql`

## Preconditions (must be true)
- Target project is the approved dev/fresh Supabase project (`xamxvqrvcnuhayhfrvjq`) or another explicitly approved project.
- User gives explicit approval to apply RLS/migration now.
- Backup/snapshot confirmed by user before apply.
- Web app code includes onboarding RPC fallback/RPC path (`apps/web-admin/src/app/onboarding/actions.ts`) deployed or available locally for test.

## Apply (manual, after approval only)
1. Open Supabase SQL Editor for the approved project.
2. Review `supabase/migrations/202612080002_core_rls_draft.sql` (final review).
3. Execute the SQL.
4. Confirm no errors.

## Post-Apply Verification (manual)
1. **Auth/Bootstrap (new user)**
   - Sign up a new auth user.
   - Complete `/onboarding`.
   - Confirm records created: tenant, branch, user profile, owner role, user_roles, base currency.
2. **Existing user**
   - Login existing bootstrapped user.
   - Open `/app` and `/me` (should load profile/tenant/roles).
3. **Settings CRUD (Owner)**
   - Add currency + manual exchange rate.
   - Add tax/payment method/sequence.
   - Create role and assign role to user.
4. **Audit**
   - Open `/app/audit` and confirm new audit rows exist.
5. **Tenant isolation sanity check**
   - With a second tenant/user, confirm no cross-tenant rows are visible.

## Rollback (dev/fresh only, manual)
- Use rollback section comments in the migration draft as a starting point.
- Disable RLS / drop policies/functions only after explicit approval.

## Notes
- 2026-12-17 partial verification (SQL Editor, dev): one active bootstrapped owner user exists; simulating its JWT subject returns `is_tenant_member=true` and `can_manage_tenant_settings=true`, while a random subject returns false for both. UI onboarding/settings CRUD steps above remain manually unverified.
- This draft enforces tenant isolation + basic settings-manager role gate (`Owner/Admin/Manager`).
- Fine-grained RBAC from `docs/PERMISSIONS-MATRIX.md` is still partially enforced in app code and needs follow-up.