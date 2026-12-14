import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";

const app = createApp({ env: loadEnv({ NODE_ENV: "test", PORT: "3001", AUTH_REQUIRED: "false" }) });
if (!app) throw new Error("app_not_created");
if (app.routesCount < 40) throw new Error(`routes_not_registered:${app.routesCount}`);
console.log(`core-service check ok (${app.routesCount} routes)`);
