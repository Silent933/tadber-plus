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
export async function restSelect<T>(env: AppEnv, token: string, table: string, params: QueryParams): Promise<RestResult<T>> {
  if (!isDbConfigured(env)) throw new DbNotConfiguredError();
  const baseUrl = env.SUPABASE_URL as string;
  const anonKey = env.SUPABASE_ANON_KEY as string;

  const qs = buildQuery(params);
  const url = baseUrl.replace(/\/+$/, "") + "/rest/v1/" + table + (qs ? "?" + qs : "");

  const headers = new Headers();
  headers.set("apikey", anonKey);
  headers.set("Authorization", "Bearer " + token);
  headers.set("Accept", "application/json");
  headers.set("Prefer", "count=exact");

  const res = await fetch(url, { headers });
  if (!res.ok) {
    let detail = "";
    try {
      detail = JSON.stringify(await res.json());
    } catch {
      detail = await res.text().catch(() => "");
    }
    throw new DbQueryError(res.status, detail.slice(0, 500));
  }

  const rows = (await res.json()) as T[];
  const contentRange = res.headers.get("content-range") || "";
  const m = contentRange.match(/\/(\d+)$/);
  const total = m ? Number(m[1]) : null;
  return { rows, total };
}
