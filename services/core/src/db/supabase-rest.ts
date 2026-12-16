import type { IncomingMessage } from "node:http";
import type { AppEnv } from "../config/env.ts";
import { getBearerToken } from "../common/http.ts";

export class DbNotConfiguredError extends Error {
  readonly code = "DB_NOT_CONFIGURED";
  constructor() {
    super("Supabase is not configured for the core service (SUPABASE_URL/SUPABASE_ANON_KEY).");
  }
}

export class DbQueryError extends Error {
  readonly code = "DB_QUERY_FAILED";
  readonly status: number;
  readonly detail: string;
  constructor(status: number, detail: string) {
    super("Supabase query failed (" + status + ")");
    this.status = status;
    this.detail = detail;
  }
}

export type RestResult<T> = { rows: T[]; total: number | null };
export type QueryParams = Record<string, string | number | boolean | undefined>;

export function isDbConfigured(env: AppEnv): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);
}

export function getUserToken(req: IncomingMessage): string | null {
  return getBearerToken(req);
}

function buildQuery(params: QueryParams): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    sp.append(k, String(v));
  }
  return sp.toString();
}

// RLS-aware REST read using the caller's JWT (never the service role key).
function restBase(env: AppEnv) {
  if (!isDbConfigured(env)) throw new DbNotConfiguredError();
  return {
    baseUrl: (env.SUPABASE_URL as string).replace(/\/+$/, ""),
    anonKey: env.SUPABASE_ANON_KEY as string,
  };
}

function authHeaders(token: string, anonKey: string, prefer?: string): Headers {
  const headers = new Headers();
  headers.set("apikey", anonKey);
  headers.set("Authorization", "Bearer " + token);
  headers.set("Accept", "application/json");
  if (prefer) headers.set("Prefer", prefer);
  return headers;
}

async function parseErrorDetail(res: Response): Promise<string> {
  let detail = "";
  try {
    detail = JSON.stringify(await res.json());
  } catch {
    detail = await res.text().catch(() => "");
  }
  return detail.slice(0, 500);
}

// RLS-aware REST read using the caller's JWT (never the service role key).
export async function restSelect<T>(env: AppEnv, token: string, table: string, params: QueryParams): Promise<RestResult<T>> {
  const { baseUrl, anonKey } = restBase(env);
  const qs = buildQuery(params);
  const url = baseUrl + "/rest/v1/" + table + (qs ? "?" + qs : "");

  const res = await fetch(url, { headers: authHeaders(token, anonKey, "count=exact") });
  if (!res.ok) throw new DbQueryError(res.status, await parseErrorDetail(res));

  const rows = (await res.json()) as T[];
  const contentRange = res.headers.get("content-range") || "";
  const m = contentRange.match(/\/(\d+)$/);
  const total = m ? Number(m[1]) : null;
  return { rows, total };
}

export async function restInsert<T>(env: AppEnv, token: string, table: string, body: Record<string, unknown>, params: QueryParams = {}, opts?: { upsert?: boolean }): Promise<T[]> {
  const { baseUrl, anonKey } = restBase(env);
  const qs = buildQuery({ select: "*", ...params });
  const url = baseUrl + "/rest/v1/" + table + (qs ? "?" + qs : "");
  const prefer = opts?.upsert ? "return=representation,resolution=merge-duplicates" : "return=representation";
  const headers = authHeaders(token, anonKey, prefer);
  headers.set("Content-Type", "application/json");
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new DbQueryError(res.status, await parseErrorDetail(res));
  const rows = (await res.json()) as T[];
  return rows;
}

export async function restPatch<T>(env: AppEnv, token: string, table: string, params: QueryParams, body: Record<string, unknown>): Promise<T[]> {
  const { baseUrl, anonKey } = restBase(env);
  const qs = buildQuery({ select: "*", ...params });
  const url = baseUrl + "/rest/v1/" + table + (qs ? "?" + qs : "");
  const headers = authHeaders(token, anonKey, "return=representation");
  headers.set("Content-Type", "application/json");
  const res = await fetch(url, { method: "PATCH", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new DbQueryError(res.status, await parseErrorDetail(res));
  const rows = (await res.json()) as T[];
  return rows;
}

export async function restDelete<T>(env: AppEnv, token: string, table: string, params: QueryParams): Promise<T[]> {
  const { baseUrl, anonKey } = restBase(env);
  const qs = buildQuery({ select: "*", ...params });
  const url = baseUrl + "/rest/v1/" + table + (qs ? "?" + qs : "");
  const headers = authHeaders(token, anonKey, "return=representation");
  const res = await fetch(url, { method: "DELETE", headers });
  if (!res.ok) throw new DbQueryError(res.status, await parseErrorDetail(res));
  const rows = (await res.json()) as T[];
  return rows;
}

export async function restRpc<T>(env: AppEnv, token: string, fn: string, body: Record<string, unknown>): Promise<T> {
  const { baseUrl, anonKey } = restBase(env);
  const url = baseUrl + "/rest/v1/rpc/" + fn;
  const headers = authHeaders(token, anonKey, "return=representation");
  headers.set("Content-Type", "application/json");
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new DbQueryError(res.status, await parseErrorDetail(res));
  const text = await res.text();
  if (!text) return undefined as T;
  try { return JSON.parse(text) as T; } catch { return text as unknown as T; }
}
