import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";

const env = loadEnv(process.env);
const app = createApp({ env });

const server = createServer((req, res) => {
  void app.handle(req, res);
});

server.listen(env.PORT, () => {
  console.log(`[tadber-core-api] listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
