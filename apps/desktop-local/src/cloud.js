export class CloudError extends Error {
  constructor(message, status, details) { super(message); this.status = status; this.details = details; }
}

export async function cloudFetch(cfg, session, path, { method = "GET", body, headers = {}, prefer } = {}) {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) throw new CloudError("Cloud config missing", 0);
  const url = path.startsWith("http") ? path : `${cfg.supabaseUrl}${path}`;
  const h = {
    apikey: cfg.supabaseAnonKey,
    Authorization: `Bearer ${session?.access_token || cfg.supabaseAnonKey}`,
    ...headers,
  };
  if (body !== undefined) h["Content-Type"] = h["Content-Type"] || "application/json";
  if (prefer) h["Prefer"] = prefer;
  const res = await fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error_description || data.error || data.msg)) || `HTTP ${res.status}`;
    throw new CloudError(msg, res.status, data);
  }
  return data;
}

export async function signInWithPassword(cfg, email, password) {
  const data = await cloudFetch(cfg, null, "/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password, gotrue_meta_security: {} },
  });
  return normalizeSession(data, email);
}

export async function refreshSession(cfg, session) {
  if (!session?.refresh_token) throw new CloudError("No refresh token", 401);
  const data = await cloudFetch(cfg, null, "/auth/v1/token?grant_type=refresh_token", {
    method: "POST",
    body: { refresh_token: session.refresh_token },
  });
  return normalizeSession(data, session.email);
}

function normalizeSession(data, email) {
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
    user_id: data.user?.id || null,
    email: email || data.user?.email || null,
  };
}

export function isExpired(session) {
  if (!session?.access_token) return true;
  return !session.expires_at || session.expires_at < Math.floor(Date.now() / 1000) + 60;
}

export async function authedFetch(cfg, getSession, saveSession, path, opts) {
  let session = getSession();
  if (isExpired(session)) {
    if (session?.refresh_token) {
      session = await refreshSession(cfg, session);
      saveSession(session);
    }
  }
  return cloudFetch(cfg, session, path, opts);
}
