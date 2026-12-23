import type { IncomingMessage, ServerResponse } from "node:http";
import { json, forbidden } from "../../common/http.ts";
import { getRequestUrl, parseBodyObject, requireIdempotencyKey, validateQuery } from "../../common/validation.ts";
import { DbNotConfiguredError, DbQueryError, getUserToken, isDbConfigured } from "../../db/supabase-rest.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";
import { canUsePos } from "../../auth/rbac.ts";
import * as repo from "./repository.ts";

type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(res: ServerResponse, err: unknown, requestId: string): boolean {
  if (err instanceof DbNotConfiguredError) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: err.message, trace_id: requestId } });
    return true;
  }
  if (err instanceof DbQueryError) {
    json(res, 502, { error: { code: "DB_QUERY_FAILED", message: "POS database request failed.", details: { status: err.status }, trace_id: requestId } });
    return true;
  }
  return false;
}

function begin(req: IncomingMessage, res: ServerResponse, ctx: AppContext, rc: RequestContext, label: string) {
  if (!canUsePos(rc)) {
    forbidden(res, "POS access is not allowed for this role", rc.requestId);
    return null;
  }
  if (!isDbConfigured(ctx.env)) {
    json(res, 503, { error: { code: "DB_NOT_CONFIGURED", message: `POS ${label} requires Supabase configuration.`, trace_id: rc.requestId } });
    return null;
  }
  if (!rc.tenantId) {
    json(res, 400, { error: { code: "TENANT_CONTEXT_REQUIRED", message: `A tenant context is required for POS ${label}.`, trace_id: rc.requestId } });
    return null;
  }
  const token = getUserToken(req);
  if (!token) {
    json(res, 401, { error: { code: "UNAUTHORIZED", message: `A Supabase access token is required for POS ${label}.`, trace_id: rc.requestId } });
    return null;
  }
  return { token, tenantId: rc.tenantId };
}

async function withWrite(req: IncomingMessage, res: ServerResponse, ctx: AppContext, rc: RequestContext, label: string, run: (token: string, tenantId: string, body: Record<string, unknown>, key: string) => Promise<Record<string, unknown>>) {
  const access = begin(req, res, ctx, rc, label);
  if (!access) return;
  const key = requireIdempotencyKey(req, res);
  if (!key) return;
  const body = await parseBodyObject(req, res);
  if (body == null) return;
  try {
    const result = await run(access.token, access.tenantId, body, key);
    json(res, 200, { data: result });
  } catch (err) {
    if (!fail(res, err, rc.requestId)) throw err;
  }
}

export function registerPosRoutes(add: AddRoute) {
  add("POST", "/pos/shifts/open", async (req, res, ctx, _params, rc) => {
    await withWrite(req, res, ctx, rc, "shift open", async (token, tenantId, body, key) => {
      const result = await repo.openShift(ctx.env, { token, tenantId, body, idempotencyKey: key });
      await repo.writeAudit(ctx.env, token, tenantId, "pos.shift.open", "pos_shift", result.shift_id, result);
      return result;
    });
  });

  add("POST", "/pos/shifts/close", async (req, res, ctx, _params, rc) => {
    await withWrite(req, res, ctx, rc, "shift close", async (token, tenantId, body, key) => {
      const result = await repo.closeShift(ctx.env, { token, tenantId, body, idempotencyKey: key });
      await repo.writeAudit(ctx.env, token, tenantId, "pos.shift.close", "pos_shift", result.shift_id, result);
      return result;
    });
  });

  add("GET", "/pos/shifts", async (req, res, ctx, _params, rc) => {
    const access = begin(req, res, ctx, rc, "shift list");
    if (!access) return;
    const url = getRequestUrl(req);
    if (!validateQuery(url, { allowed: ["limit"] }, res)) return;
    const limit = Number(url.searchParams.get("limit") || "50");
    try {
      json(res, 200, { data: await repo.listShifts(ctx.env, access.token, access.tenantId, Number.isFinite(limit) ? limit : 50) });
    } catch (err) {
      if (!fail(res, err, rc.requestId)) throw err;
    }
  });

  add("POST", "/pos/sales", async (req, res, ctx, _params, rc) => {
    await withWrite(req, res, ctx, rc, "sale", async (token, tenantId, body, key) => {
      if (!Array.isArray(body.lines) || body.lines.length === 0) {
        json(res, 400, { error: { code: "VALIDATION_ERROR", message: "lines must be a non-empty array.", trace_id: rc.requestId } });
        throw new Error("validation");
      }
      const result = await repo.postSale(ctx.env, { token, tenantId, body, idempotencyKey: key });
      await repo.writeAudit(ctx.env, token, tenantId, "pos.sale.post", "sales_invoice", result.invoice_id, result);
      if (result.status !== "duplicate" && typeof result.invoice_id === "string") {
        await repo.enqueueNotificationEvent(ctx.env, token, tenantId, {
          eventType: "pos.sale.completed",
          source: "pos_sale",
          sourceId: result.invoice_id,
          payload: {
            invoice_id: result.invoice_id,
            invoice_no: result.invoice_no ?? null,
            total: result.total ?? null,
            currency_code: body.currency_code ?? "USD",
            branch_id: body.branch_id ?? null,
            warehouse_id: body.warehouse_id ?? null,
            shift_id: body.shift_id ?? null,
          },
        });
      }
      return result;
    });
  });

  add("POST", "/pos/returns", async (req, res, ctx, _params, rc) => {
    await withWrite(req, res, ctx, rc, "return", async (token, tenantId, body, key) => {
      if (!Array.isArray(body.lines) || body.lines.length === 0) {
        json(res, 400, { error: { code: "VALIDATION_ERROR", message: "lines must be a non-empty array.", trace_id: rc.requestId } });
        throw new Error("validation");
      }
      const result = await repo.createReturn(ctx.env, { token, tenantId, body, idempotencyKey: key });
      await repo.writeAudit(ctx.env, token, tenantId, "pos.return.post", "sales_return", result.return_id, result);
      if (result.status !== "duplicate" && typeof result.return_id === "string") {
        await repo.enqueueNotificationEvent(ctx.env, token, tenantId, {
          eventType: "pos.return.completed",
          source: "pos_return",
          sourceId: result.return_id,
          payload: {
            return_id: result.return_id,
            original_invoice_id: body.original_invoice_id ?? null,
            total: result.total ?? null,
            currency_code: body.currency_code ?? "USD",
            reason: body.reason ?? null,
          },
        });
      }
      return result;
    });
  });

  add("POST", "/pos/sync/push", async (req, res, ctx, _params, rc) => {
    await withWrite(req, res, ctx, rc, "sync push", async (token, tenantId, body, key) => {
      if (!Array.isArray(body.events)) {
        json(res, 400, { error: { code: "VALIDATION_ERROR", message: "events must be an array.", trace_id: rc.requestId } });
        throw new Error("validation");
      }
      return repo.syncPush(ctx.env, { token, tenantId, body, idempotencyKey: key });
    });
  });

  add("GET", "/pos/z-report", async (req, res, ctx, _params, rc) => {
    const access = begin(req, res, ctx, rc, "Z report");
    if (!access) return;
    const url = getRequestUrl(req);
    if (!validateQuery(url, { allowed: ["shift_id"] }, res)) return;
    const shiftId = url.searchParams.get("shift_id") || "";
    if (!UUID.test(shiftId)) {
      json(res, 400, { error: { code: "VALIDATION_ERROR", message: "shift_id must be a UUID.", trace_id: rc.requestId } });
      return;
    }
    try {
      json(res, 200, { data: await repo.zReport(ctx.env, access.token, access.tenantId, shiftId) });
    } catch (err) {
      if (!fail(res, err, rc.requestId)) throw err;
    }
  });

  add("GET", "/pos/invoices", async (req, res, ctx, _params, rc) => {
    const access = begin(req, res, ctx, rc, "invoice list");
    if (!access) return;
    const url = getRequestUrl(req);
    if (!validateQuery(url, { allowed: ["limit", "shift_id"] }, res)) return;
    const limit = Number(url.searchParams.get("limit") || "50");
    const shiftId = url.searchParams.get("shift_id") || null;
    if (shiftId && !UUID.test(shiftId)) {
      json(res, 400, { error: { code: "VALIDATION_ERROR", message: "shift_id must be a UUID.", trace_id: rc.requestId } });
      return;
    }
    try {
      json(res, 200, { data: await repo.listInvoices(ctx.env, access.token, access.tenantId, shiftId, Number.isFinite(limit) ? limit : 50) });
    } catch (err) {
      if (!fail(res, err, rc.requestId)) throw err;
    }
  });

  add("GET", "/pos/returns", async (req, res, ctx, _params, rc) => {
    const access = begin(req, res, ctx, rc, "return list");
    if (!access) return;
    const url = getRequestUrl(req);
    if (!validateQuery(url, { allowed: ["limit", "shift_id"] }, res)) return;
    const limit = Number(url.searchParams.get("limit") || "50");
    const shiftId = url.searchParams.get("shift_id") || null;
    if (shiftId && !UUID.test(shiftId)) {
      json(res, 400, { error: { code: "VALIDATION_ERROR", message: "shift_id must be a UUID.", trace_id: rc.requestId } });
      return;
    }
    try {
      json(res, 200, { data: await repo.listReturns(ctx.env, access.token, access.tenantId, shiftId, Number.isFinite(limit) ? limit : 50) });
    } catch (err) {
      if (!fail(res, err, rc.requestId)) throw err;
    }
  });
}
