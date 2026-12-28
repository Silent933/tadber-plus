import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Local-first secret hygiene: read optional untracked .env.local without overriding real env vars.
export function loadLocalEnvFile() {
  if (process.env.TADBER_SKIP_LOCAL_ENV === "1") return false;
  const file = process.env.TADBER_ENV_FILE
    ? path.resolve(process.env.TADBER_ENV_FILE)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env.local");
  if (!fs.existsSync(file)) return false;
  if (typeof process.loadEnvFile !== "function") return false;
  process.loadEnvFile(file);
  return true;
}
loadLocalEnvFile();

export function getConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const anon = (process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
  return {
    supabaseUrl: url,
    supabaseAnonKey: anon,
    port: Number(process.env.TADBER_DESKTOP_PORT || 4310),
    deviceId: (process.env.TADBER_DEVICE_ID || process.env.COMPUTERNAME || "desktop").trim(),
    licensePolicyUrl: (process.env.TADBER_LICENSE_POLICY_URL || "").trim(),
  };
}

export function assertCloudConfig(cfg) {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    throw new Error("Missing SUPABASE_URL/SUPABASE_ANON_KEY. Set env vars or apps/desktop-local/.env.local (do not commit secrets).");
  }
}
