import type { IncomingMessage, ServerResponse } from "node:http";
import { json } from "../../common/http.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";

type RouteMeta = { method: string; path: string; isPublic: boolean };
type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

export function registerMetaRoutes(add: AddRoute, getRoutes: () => RouteMeta[]) {
  add("GET", "/api/v1/meta/routes", async (_req, res) => {
    const routes = getRoutes().sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));
    json(res, 200, {
      data: {
        count: routes.length,
        routes,
      },
    });
  }, { public: true });
}
