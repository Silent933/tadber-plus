export type AppEnv = {
  NODE_ENV: "development" | "test" | "production";
  PORT: number;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  AUTH_REQUIRED: boolean;
};

function bool(input: string | undefined, defaultValue: boolean): boolean {
  if (input == null || input.trim() === "") return defaultValue;
  const v = input.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  return defaultValue;
}

export function loadEnv(input: NodeJS.ProcessEnv): AppEnv {
  const nodeEnv = (input.NODE_ENV || "development").trim();
  const env: AppEnv["NODE_ENV"] =
    nodeEnv === "production" ? "production" : nodeEnv === "test" ? "test" : "development";

  const portRaw = (input.PORT || "3001").trim();
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid PORT: ${portRaw}`);
  }

  return {
    NODE_ENV: env,
    PORT: port,
    SUPABASE_URL: input.SUPABASE_URL?.trim() || undefined,
    SUPABASE_ANON_KEY: input.SUPABASE_ANON_KEY?.trim() || undefined,
    SUPABASE_SERVICE_ROLE_KEY: input.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined,
    // Default true outside tests; can be disabled explicitly for local scaffold demos.
    AUTH_REQUIRED: bool(input.AUTH_REQUIRED, env !== "test"),
  };
}
