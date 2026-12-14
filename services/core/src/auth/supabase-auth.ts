import type { IncomingMessage } from "node:http";
import type { AppEnv } from "../config/env.ts";
import { getBearerToken } from "../common/http.ts";
import type { AuthUser, RequestContext, TenantMembership } from "./types.ts";

function makeRequestId() {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function supabaseFetch(env: AppEnv, path: string, token: string, init?: RequestInit) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    throw new Error("AUTH_CONFIG_MISSING: SUPABASE_URL/SUPABASE_ANON_KEY are required");
  }
  const url = `${env.SUPABASE_URL.replace(/\/$/, "")}${path}`;
  const headers = new Headers(init?.headers || {});
  headers.set("apikey", env.SUPABASE_ANON_KEY);
  headers.set("Authorization", `Bearer ${token}`);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  return fetch(url, { ...init, headers });
}

async function getAuthUser(env: AppEnv, token: string): Promise<AuthUser> {
  const res = await supabaseFetch(env, "/auth/v1/user", token);
  if (res.status === 401 || res.status === 403) throw new Error("AUTH_INVALID_TOKEN");
  if (!res.ok) throw new Error(`AUTH_LOOKUP_FAILED:${res.status}`);
  const body = await res.json() as any;
  const id = body?.id;
  if (!id || typeof id !== "string") throw new Error("AUTH_LOOKUP_FAILED:missing_user_id");
  return { id, email: body?.email ?? null, role: body?.role };
}

async function getProfileAndMemberships(env: AppEnv, token: string, authUserId: string) {
  // RLS-aware reads using the user's JWT (anon key + bearer token).
  const profileRes = await supabaseFetch(
    env,
    `/rest/v1/users?select=id,tenant_id,full_name,email,auth_user_id&auth_user_id=eq.${encodeURIComponent(authUserId)}&limit=1`,
    token
  );
  if (!profileRes.ok) throw new Error(`AUTH_PROFILE_LOOKUP_FAILED:${profileRes.status}`);
  const profiles = await profileRes.json() as any[];
  const profile = profiles?.[0] || null;
  if (!profile) {
    return { profile: null, memberships: [] as TenantMembership[], tenantId: null };
  }

  const rolesRes = await supabaseFetch(
    env,
    `/rest/v1/user_roles?select=role_id,branch_id,roles(name,tenant_id)&user_id=eq.${encodeURIComponent(profile.id)}`,
    token
  );
  if (!rolesRes.ok) throw new Error(`AUTH_ROLE_LOOKUP_FAILED:${rolesRes.status}`);
  const rows = await rolesRes.json() as any[];
  const memberships: TenantMembership[] = (rows || []).map((row) => ({
    tenant_id: row?.roles?.tenant_id ?? profile.tenant_id,
    role_id: row?.role_id,
    role_name: row?.roles?.name ?? "unknown",
    branch_id: row?.branch_id ?? null,
  }));

  return {
    profile: {
      id: profile.id,
      tenant_id: profile.tenant_id,
      full_name: profile.full_name ?? null,
      email: profile.email ?? null,
    },
    memberships,
    tenantId: profile.tenant_id ?? null,
  };
}

export async function buildRequestContext(req: IncomingMessage, env: AppEnv): Promise<RequestContext> {
  const requestId = makeRequestId();
  const token = getBearerToken(req);
  if (!token) {
    return { requestId, authUser: null, profile: null, memberships: [], tenantId: null };
  }
  const authUser = await getAuthUser(env, token);
  const { profile, memberships, tenantId } = await getProfileAndMemberships(env, token, authUser.id);
  return { requestId, authUser, profile, memberships, tenantId };
}
