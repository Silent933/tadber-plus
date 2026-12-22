import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

// Trusted server-only client for verified provider webhooks.
// SUPABASE_SERVICE_ROLE_KEY is an environment secret and is never logged or committed.
export function createServiceRoleClient() {
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!publicEnv.supabaseUrl || !serviceRoleKey) return null;
  return createSupabaseClient(publicEnv.supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
