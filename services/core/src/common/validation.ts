import type { IncomingMessage, ServerResponse } from "node:http";
import { json, readJsonBody } from "./http.ts";

export type QuerySpec = {
  allowed: string[];
  enums?: Record<string, string[]>;
  booleans?: string[];
  integers?: string[];
};

export type BodySpec = {
  required?: string[];
  allowed?: string[];
  enums?: Record<string, string[]>;
  allowEmpty?: boolean; // allow undefined body
};

export type RouteValidationSpec = {
  query?: QuerySpec;
  body?: BodySpec;
  idempotency?: boolean;
};

function traceId(res: ServerResponse): string | undefined {
  const v = res.getHeader("X-Request-Id");
  if (typeof v === "string" && v.trim()) return v;
  if (Array.isArray(v) && typeof v[0] === "string" && v[0].trim()) return v[0];
  return undefined;
}

function err(res: ServerResponse, status: number, code: string, message: string, details?: unknown) {
  const trace_id = traceId(res);
  json(res, status, { error: { code, message, ...(details === undefined ? {} : { details }), ...(trace_id ? { trace_id } : {}) } });
}

export function getRequestUrl(req: IncomingMessage): URL {
  return new URL(req.url || "/", "http://localhost");
}

export function requireIdempotencyKey(req: IncomingMessage, res: ServerResponse): string | null {
  const header = req.headers["idempotency-key"];
  const value = Array.isArray(header) ? header[0] : header;
  const key = value?.trim();
  if (!key) {
    err(res, 400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key header is required for this endpoint.", { header: "Idempotency-Key" });
    return null;
  }
  return key;
}

export async function parseBodyObject(req: IncomingMessage, res: ServerResponse): Promise<Record<string, unknown> | null | undefined> {
  try {
    const body = await readJsonBody<unknown>(req);
    if (body === undefined) return undefined;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      err(res, 400, "VALIDATION_ERROR", "JSON body must be an object.");
      return null;
    }
    return body as Record<string, unknown>;
  } catch {
    err(res, 400, "INVALID_JSON", "Request body is not valid JSON.");
    return null;
  }
}

export function validateQuery(url: URL, spec: QuerySpec, res: ServerResponse): boolean {
  const query: Record<string, string> = {};
  for (const [k, v] of url.searchParams.entries()) query[k] = v;
  const allowedSet = new Set(spec.allowed);
  const unknown = Object.keys(query).filter((k) => !allowedSet.has(k));
  if (unknown.length > 0) {
    err(res, 400, "VALIDATION_ERROR", "Unknown query parameters.", { unknown, allowed: spec.allowed });
    return false;
  }
  for (const key of spec.booleans || []) {
    const v = query[key];
    if (v !== undefined && !["1","0","true","false"].includes(v.toLowerCase())) {
      err(res, 400, "VALIDATION_ERROR", `Invalid boolean query parameter: ${key}`, { key, allowed: ["1","0","true","false"] });
      return false;
    }
  }
  for (const key of spec.integers || []) {
    const v = query[key];
    if (v !== undefined && (!/^\d+$/.test(v) || Number(v) < 0)) {
      err(res, 400, "VALIDATION_ERROR", `Invalid integer query parameter: ${key}`, { key });
      return false;
    }
  }
  for (const [key, allowed] of Object.entries(spec.enums || {})) {
    const v = query[key];
    if (v !== undefined && !allowed.includes(v)) {
      err(res, 400, "VALIDATION_ERROR", `Invalid value for query parameter: ${key}`, { key, allowed });
      return false;
    }
  }
  return true;
}

function validateBodyObject(body: Record<string, unknown> | undefined, spec: BodySpec, res: ServerResponse): boolean {
  const required = spec.required || [];
  const missing = required.filter((f) => body?.[f] === undefined || body?.[f] === null || body?.[f] === "");
  if (missing.length > 0) {
    err(res, 400, "VALIDATION_ERROR", "Missing required fields.", { missing });
    return false;
  }
  if (spec.allowed && body) {
    const allowedSet = new Set(spec.allowed);
    const unknown = Object.keys(body).filter((k) => !allowedSet.has(k));
    if (unknown.length > 0) {
      err(res, 400, "VALIDATION_ERROR", "Unknown fields in request body.", { unknown, allowed: spec.allowed });
      return false;
    }
  }
  for (const [field, allowed] of Object.entries(spec.enums || {})) {
    const v = body?.[field];
    if (v === undefined || v === null || v === "") continue;
    if (typeof v !== "string" || !allowed.includes(v)) {
      err(res, 400, "VALIDATION_ERROR", `Invalid value for ${field}.`, { field, allowed });
      return false;
    }
  }
  return true;
}

export async function validateRequest(req: IncomingMessage, res: ServerResponse, spec: RouteValidationSpec): Promise<{ body: Record<string, unknown> | undefined } | null> {
  if (spec.query) {
    const url = getRequestUrl(req);
    if (!validateQuery(url, spec.query, res)) return null;
  }
  if (spec.idempotency) {
    if (!requireIdempotencyKey(req, res)) return null;
  }
  if (spec.body) {
    const body = await parseBodyObject(req, res);
    if (body === null) return null;
    if (body === undefined && !spec.body.allowEmpty && (spec.body.required?.length || 0) > 0) {
      err(res, 400, "VALIDATION_ERROR", "Request body is required.");
      return null;
    }
    if (!validateBodyObject(body, spec.body, res)) return null;
    return { body };
  }
  return { body: undefined };
}
