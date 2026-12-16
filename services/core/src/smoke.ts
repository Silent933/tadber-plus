import { createServer } from "node:http";
import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";

async function main() {
  // Smoke A: auth required but no Supabase config (expected 503 for protected routes)
  const envAuth = loadEnv({ NODE_ENV: "test", PORT: "3001", AUTH_REQUIRED: "true" });
  const appAuth = createApp({ env: envAuth });
  const serverA = createServer((req, res) => { void appAuth.handle(req, res); });
  await new Promise<void>((resolve) => serverA.listen(0, "127.0.0.1", () => resolve()));
  const portA = (serverA.address() as any).port;
  const baseA = `http://127.0.0.1:${portA}`;

  const results: any[] = [];
  async function hit(name: string, base: string, path: string, init?: RequestInit) {
    const res = await fetch(base + path, init);
    const text = await res.text();
    let body: any = text;
    try { body = JSON.parse(text); } catch {}
    results.push({ name, status: res.status, request_id: res.headers.get("x-request-id"), body });
  }

  await hit("health", baseA, "/health");
  await hit("meta_routes_public", baseA, "/api/v1/meta/routes");
  await hit("protected_me_no_supabase_config", baseA, "/api/v1/me");
  await new Promise<void>((resolve) => serverA.close(() => resolve()));

  // Smoke B: auth disabled to validate route-level behavior without DB
  const envNoAuth = loadEnv({ NODE_ENV: "test", PORT: "3001", AUTH_REQUIRED: "false" });
  const appNoAuth = createApp({ env: envNoAuth });
  const serverB = createServer((req, res) => { void appNoAuth.handle(req, res); });
  await new Promise<void>((resolve) => serverB.listen(0, "127.0.0.1", () => resolve()));
  const portB = (serverB.address() as any).port;
  const baseB = `http://127.0.0.1:${portB}`;

  await hit("categories_read_no_db_503", baseB, "/api/v1/catalog/categories");
  await hit("products_read_no_db_503", baseB, "/api/v1/catalog/products");
  await hit("units_read_no_db_503", baseB, "/api/v1/catalog/units");
  await hit("price_lists_read_no_db_503", baseB, "/api/v1/catalog/price-lists");
  await hit("warehouses_read_no_db_503", baseB, "/api/v1/inventory/warehouses");
  await hit("stock_items_read_no_db_503", baseB, "/api/v1/inventory/stock-items");
  await hit("movements_read_no_db_503", baseB, "/api/v1/inventory/movements");
  await hit("batches_read_no_db_503", baseB, "/api/v1/inventory/batches");
  await hit("products_bad_query_400", baseB, "/api/v1/catalog/products?foo=1");
  await hit("product_by_bad_id_400", baseB, "/api/v1/catalog/products/not-a-uuid");
  await hit("stock_summary_bad_id_400", baseB, "/api/v1/inventory/stock-items/not-a-uuid/summary");
  await hit("create_category_no_db_503", baseB, "/api/v1/catalog/categories", { method:"POST", headers: { "content-type":"application/json" }, body: JSON.stringify({ name_ar:"x" }) });
  await hit("create_warehouse_no_db_503", baseB, "/api/v1/inventory/warehouses", { method:"POST", headers: { "content-type":"application/json" }, body: JSON.stringify({ name_ar:"Main" }) });
  await hit("adjustment_missing_idempotency_400", baseB, "/api/v1/inventory/movements/adjustment", { method:"POST", headers: { "content-type":"application/json" }, body: JSON.stringify({ warehouse_id:"00000000-0000-0000-0000-000000000001", variant_id:"00000000-0000-0000-0000-000000000002", qty_delta_in_base:-1, reason:"x" }) });
  await hit("adjustment_with_idempotency_no_db_503", baseB, "/api/v1/inventory/movements/adjustment", { method:"POST", headers: { "content-type":"application/json", "Idempotency-Key":"test-key-1" }, body: JSON.stringify({ warehouse_id:"00000000-0000-0000-0000-000000000001", variant_id:"00000000-0000-0000-0000-000000000002", qty_delta_in_base:-1, reason:"x" }) });
  await hit("opening_balance_missing_idempotency_400", baseB, "/api/v1/inventory/movements/opening-balance", { method:"POST", headers: { "content-type":"application/json" }, body: JSON.stringify({ warehouse_id:"00000000-0000-0000-0000-000000000001", variant_id:"00000000-0000-0000-0000-000000000002", qty:5 }) });
  await hit("opening_balance_with_idempotency_no_db_503", baseB, "/api/v1/inventory/movements/opening-balance", { method:"POST", headers: { "content-type":"application/json", "Idempotency-Key":"test-key-2" }, body: JSON.stringify({ warehouse_id:"00000000-0000-0000-0000-000000000001", variant_id:"00000000-0000-0000-0000-000000000002", qty:5 }) });
  await hit("transfer_complete_missing_idempotency_400", baseB, "/api/v1/inventory/transfers/00000000-0000-0000-0000-000000000099/complete", { method:"POST", headers: { "content-type":"application/json" }, body: JSON.stringify({}) });
  await hit("transfer_complete_with_idempotency_no_db_503", baseB, "/api/v1/inventory/transfers/00000000-0000-0000-0000-000000000099/complete", { method:"POST", headers: { "content-type":"application/json", "Idempotency-Key":"test-key-3" }, body: JSON.stringify({}) });
  await new Promise<void>((resolve) => serverB.close(() => resolve()));

  const summary = results.map((r) => `${r.name}=${r.status}`);
  console.log(summary.join(" | "));
  console.log(JSON.stringify(results));
}

main().catch((e) => { console.error(e); process.exit(1); });
