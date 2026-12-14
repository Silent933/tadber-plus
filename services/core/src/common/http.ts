import type { IncomingMessage, ServerResponse } from "node:http";

export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    details?: unknown;
    trace_id?: string;
  };
};

function traceIdFromRes(res: ServerResponse): string | undefined {
  const v = res.getHeader("X-Request-Id");
  if (typeof v === "string" && v.trim()) return v;
  if (Array.isArray(v) && typeof v[0] === "string" && v[0].trim()) return v[0];
  return undefined;
}

function withTrace(body: ApiErrorBody, traceId?: string): ApiErrorBody {
  const tid = traceId || body.error.trace_id;
  if (!tid) return body;
  return { error: { ...body.error, trace_id: tid } };
}

export function json(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(payload));
  res.end(payload);
}

export function badRequest(res: ServerResponse, code: string, message: string, details?: unknown, traceId?: string) {
  json(res, 400, withTrace({ error: { code, message, details } }, traceId || traceIdFromRes(res)));
}

export function notFound(res: ServerResponse, path: string, traceId?: string) {
  json(res, 404, withTrace({ error: { code: "NOT_FOUND", message: `Route not found: ${path}` } }, traceId || traceIdFromRes(res)));
}

export function notImplemented(res: ServerResponse, feature: string, traceId?: string) {
  json(res, 501, withTrace({
    error: { code: "NOT_IMPLEMENTED", message: `${feature} is not implemented yet (P2 scaffold).` },
  }, traceId || traceIdFromRes(res)));
}

export function unauthorized(res: ServerResponse, message = "Authentication required", traceId?: string) {
  json(res, 401, withTrace({ error: { code: "UNAUTHORIZED", message } }, traceId || traceIdFromRes(res)));
}

export function forbidden(res: ServerResponse, message = "Insufficient permissions", traceId?: string) {
  json(res, 403, withTrace({ error: { code: "FORBIDDEN", message } }, traceId || traceIdFromRes(res)));
}

export function serviceUnavailable(res: ServerResponse, message: string, details?: unknown, traceId?: string) {
  json(res, 503, withTrace({ error: { code: "SERVICE_UNAVAILABLE", message, details } }, traceId || traceIdFromRes(res)));
}

export async function readJsonBody<T = unknown>(req: IncomingMessage): Promise<T | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  if (chunks.length === 0) return undefined;
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return undefined;
  return JSON.parse(raw) as T;
}

export function getBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const m = value.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

export function errorResponse(res: ServerResponse, err: unknown, traceId?: string) {
  const message = err instanceof Error ? err.message : "Internal server error";
  const tid = traceId || traceIdFromRes(res);
  if (message.includes("Invalid PORT")) {
    json(res, 500, withTrace({ error: { code: "INVALID_CONFIG", message } }, tid));
    return;
  }
  if (message.startsWith("AUTH_")) {
    json(res, 401, withTrace({ error: { code: "UNAUTHORIZED", message } }, tid));
    return;
  }
  json(res, 500, withTrace({ error: { code: "INTERNAL_ERROR", message } }, tid));
}
