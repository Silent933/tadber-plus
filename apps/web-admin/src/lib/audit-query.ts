import "server-only";

export type AuditFilters = {
  q: string;
  action: string;
  entityType: string;
  actor: string;
  from: string;
  to: string;
  page: number;
  pageSize: number;
};

export function parseAuditFilters(params: URLSearchParams | Record<string, string | string[] | undefined>): AuditFilters {
  const get = (key: string) => {
    const raw = typeof params.get === "function" ? params.get(key) : (params as Record<string, string | string[] | undefined>)[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    return typeof value === "string" ? value.trim() : "";
  };
  const page = Math.max(1, Math.min(10000, Number(get("page")) || 1));
  const pageSize = Math.max(5, Math.min(100, Number(get("page_size")) || 25));
  const rawFrom = get("from");
  const rawTo = get("to");
  return {
    q: get("q"),
    action: get("action"),
    entityType: get("entity_type"),
    actor: get("actor"),
    from: rawFrom.length === 10 ? `${rawFrom}T00:00:00Z` : rawFrom,
    to: rawTo.length === 10 ? `${rawTo}T23:59:59Z` : rawTo,
    page,
    pageSize,
  };
}

export function applyAuditFilters(query: any, filters: AuditFilters): any {
  let out = query;
  if (filters.q) out = out.ilike("action", `%${filters.q}%`);
  if (filters.action) out = out.eq("action", filters.action);
  if (filters.entityType) out = out.eq("entity_type", filters.entityType);
  if (filters.actor) out = out.eq("actor_user_id", filters.actor);
  if (filters.from) out = out.gte("created_at", filters.from);
  if (filters.to) out = out.lte("created_at", filters.to);
  return out;
}

export function toCsv(rows: Record<string, any>[]): string {
  const columns = ["created_at", "action", "entity_type", "entity_id", "actor_user_id", "reason", "before_json", "after_json"];
  const escape = (v: unknown) => {
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  return ["\uFEFF" + columns.join(","), ...rows.map((r) => columns.map((c) => escape(r[c])).join(","))].join("\r\n");
}
