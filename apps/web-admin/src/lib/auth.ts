import { createClient } from "@/lib/supabase/server";

export type SessionContext = {
  authUser: { id: string; email: string | null } | null;
  profile: {
    id: string;
    tenant_id: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    status: string;
    default_branch_id: string | null;
  } | null;
  tenant: {
    id: string;
    name_ar: string;
    name_en: string | null;
    status: string;
    default_currency_code: string | null;
    timezone: string;
  } | null;
  memberships: Array<{
    role_id: string;
    role_name: string;
    branch_id: string | null;
    branch_name: string | null;
  }>;
};

export async function getSessionContext(): Promise<SessionContext> {
  const supabase = createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user) {
    return { authUser: null, profile: null, tenant: null, memberships: [] };
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id, tenant_id, full_name, email, phone, status, default_branch_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (!profile) {
    return {
      authUser: { id: user.id, email: user.email ?? null },
      profile: null,
      tenant: null,
      memberships: []
    };
  }

  const [{ data: tenant }, { data: roleRows }] = await Promise.all([
    supabase
      .from("tenants")
      .select("id, name_ar, name_en, status, default_currency_code, timezone")
      .eq("id", profile.tenant_id)
      .maybeSingle(),
    supabase
      .from("user_roles")
      .select("role_id, branch_id, roles(name), branches(name)")
      .eq("user_id", profile.id)
  ]);

  const memberships = (roleRows ?? []).map((row: any) => ({
    role_id: row.role_id as string,
    role_name: (row.roles?.name as string | undefined) ?? row.role_id,
    branch_id: (row.branch_id as string | null) ?? null,
    branch_name: (row.branches?.name as string | null | undefined) ?? null
  }));

  return {
    authUser: { id: user.id, email: user.email ?? null },
    profile,
    tenant: tenant ?? null,
    memberships
  };
}
