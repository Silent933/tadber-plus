import type { IncomingMessage, ServerResponse } from "node:http";
import { json } from "../../common/http.ts";
import type { AppContext } from "../../app.ts";
import type { RequestContext } from "../../auth/types.ts";

type AddRoute = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse, ctx: AppContext, params: Record<string, string>, requestCtx: RequestContext) => Promise<void> | void, opts?: { public?: boolean }) => void;

export function registerMeRoutes(add: AddRoute) {
  add("GET", "/api/v1/me", async (_req, res, _ctx, _params, requestCtx) => {
    json(res, 200, {
      data: {
        request_id: requestCtx.requestId,
        user: requestCtx.authUser,
        profile: requestCtx.profile,
        memberships: requestCtx.memberships,
        tenant_id: requestCtx.tenantId,
      },
    });
  });
}
