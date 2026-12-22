import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { json, notFound, errorResponse, unauthorized, serviceUnavailable } from "./common/http.ts";
import { loadEnv } from "./config/env.ts";
import { registerCatalogRoutes } from "./modules/catalog/routes.ts";
import { registerInventoryRoutes } from "./modules/inventory/routes.ts";
import { registerMeRoutes } from "./modules/me/routes.ts";
import { registerMetaRoutes } from "./modules/meta/routes.ts";
import { registerPosRoutes } from "./modules/pos/routes.ts";
import { registerAccountingRoutes } from "./modules/accounting/routes.ts";
import { registerCrmRoutes } from "./modules/crm/routes.ts";
import { registerHrRoutes } from "./modules/hr/routes.ts";
import { registerNotificationsRoutes } from "./modules/notifications/routes.ts";
import { buildRequestContext } from "./auth/supabase-auth.ts";
import type { RequestContext } from "./auth/types.ts";

export type Env = ReturnType<typeof loadEnv>;
export type AppContext = { env: Env };

type Handler = (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void;
export type RouteMeta = { method: string; path: string; isPublic: boolean };
type Route = { method: string; path: string; pattern: RegExp; keys: string[]; handler: Handler; isPublic: boolean };

function compilePath(path: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const re = path
    .split("/")
    .map((part) => {
      if (part.startsWith(":")) {
        keys.push(part.slice(1));
        return "([^/]+)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { pattern: new RegExp(`^${re}$`), keys };
}

function isPublicPath(method: string, path: string) {
  if (method === "OPTIONS") return true;
  if (path === "/health") return true;
  if (path.endsWith("/health")) return true;
  return false;
}

export function createApp(ctx: AppContext) {
  const routes: Route[] = [];

  function add(method: string, path: string, handler: Handler, opts?: { public?: boolean }) {
    const { pattern, keys } = compilePath(path);
    routes.push({ method: method.toUpperCase(), path, pattern, keys, handler, isPublic: opts?.public ?? isPublicPath(method.toUpperCase(), path) });
  }

  add("GET", "/health", async (_req, res, appCtx) => {
    json(res, 200, {
      ok: true,
      service: "tadber-core-api",
      env: appCtx.env.NODE_ENV,
      version: "0.0.1",
      time: new Date().toISOString(),
      auth_required: appCtx.env.AUTH_REQUIRED,
      supabase_configured: Boolean(appCtx.env.SUPABASE_URL && appCtx.env.SUPABASE_ANON_KEY),
    });
  }, { public: true });

  registerMeRoutes(add);
  registerCatalogRoutes(add);
  registerInventoryRoutes(add);
  registerPosRoutes(add);
  registerAccountingRoutes(add);
  registerCrmRoutes(add);
  registerHrRoutes(add);
  registerNotificationsRoutes(add);
  registerMetaRoutes(add, () => routes.map((r) => ({ method: r.method, path: r.path, isPublic: r.isPublic })));

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const requestId = (typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"].trim()) || `req_${randomUUID()}`;
    res.setHeader("X-Request-Id", requestId);
    try {
      const method = (req.method || "GET").toUpperCase();
      const url = new URL(req.url || "/", "http://localhost");
      const pathname = url.pathname;

      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,Idempotency-Key,X-Request-Id");
      if (method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      for (const route of routes) {
        if (route.method !== method) continue;
        const m = pathname.match(route.pattern);
        if (!m) continue;

        const params: Record<string, string> = {};
        route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1] || ""); });

        const requiresAuth = ctx.env.AUTH_REQUIRED && !route.isPublic;
        let requestCtx: RequestContext = { requestId, authUser: null, profile: null, memberships: [], tenantId: null };
        if (requiresAuth) {
          if (!ctx.env.SUPABASE_URL || !ctx.env.SUPABASE_ANON_KEY) {
            return serviceUnavailable(res, "Auth is required but Supabase env is not configured for core service.", undefined, requestId);
          }
          requestCtx = await buildRequestContext(req, ctx.env);
          requestCtx.requestId = requestId; // preserve transport request id
          if (!requestCtx.authUser) return unauthorized(res, "Authentication required", requestId);
        } else {
          // Optional context loading when token exists and config exists.
          if (ctx.env.SUPABASE_URL && ctx.env.SUPABASE_ANON_KEY) {
            try {
              requestCtx = await buildRequestContext(req, ctx.env);
              requestCtx.requestId = requestId;
            } catch {
              // ignore optional context errors on public/non-auth routes
            }
          }
        }

        await route.handler(req, res, ctx, params, requestCtx);
        return;
      }

      notFound(res, pathname, requestId);
    } catch (err) {
      errorResponse(res, err, requestId);
    }
  }

  return {
    handle,
    routesCount: routes.length,
    routes: routes.map((r) => ({ method: r.method, path: r.path, isPublic: r.isPublic })),
  };
}
