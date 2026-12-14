export type AuthUser = {
  id: string;
  email?: string | null;
  role?: string;
};

export type TenantMembership = {
  tenant_id: string;
  role_id: string;
  role_name: string;
  branch_id: string | null;
};

export type RequestContext = {
  requestId: string;
  authUser: AuthUser | null;
  profile: {
    id: string;
    tenant_id: string;
    full_name: string | null;
    email: string | null;
  } | null;
  memberships: TenantMembership[];
  tenantId: string | null;
};
