import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { ensureModuleSchema } from "./local-modules.js";

export function openDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;");
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`
    create table if not exists meta(key text primary key, value text not null);
    create table if not exists session(
      id integer primary key check(id=1),
      access_token text, refresh_token text, expires_at integer, user_id text, email text, tenant_id text
    );
    insert or ignore into session(id) values(1);

    create table if not exists activation(
      id integer primary key check(id=1),
      tenant_id text, kid text, key_fingerprint text, key_payload_json text, activated_at text
    );
    create table if not exists revoked_activation_keys(
      id text primary key, kid text, key_fingerprint text, reason text, created_at text not null
    );
    create table if not exists applied_license_commands(
      id text primary key, command_fingerprint text unique, kid text, cmd text, reason text,
      payload_json text, applied_at text not null
    );

    create table if not exists local_users(
      id text primary key, tenant_id text, username text not null unique, display_name text not null,
      role text not null check(role in ('manager','cashier')), password_hash text not null,
      is_active integer not null default 1, created_at text not null, created_by text,
      updated_at text, synced_at text
    );

    create table if not exists local_sessions(
      token text primary key, user_id text not null, created_at text not null, expires_at text not null,
      last_seen_at text
    );

    create table if not exists activity_logs(
      id text primary key, tenant_id text, actor_user_id text, actor_name text not null,
      actor_role text not null, action text not null, entity_type text, entity_id text,
      before_json text, after_json text, details_json text, created_at text not null, synced_at text
    );
    create index if not exists idx_activity_logs_created on activity_logs(created_at desc);
    create index if not exists idx_activity_logs_actor on activity_logs(actor_name);
    create index if not exists idx_activity_logs_synced on activity_logs(synced_at);

    create table if not exists local_variants(
      id text primary key, tenant_id text, product_id text, name text, sku text, barcode text,
      unit_id text, price numeric, currency_code text, is_active integer default 1, updated_at text
    );
    create index if not exists idx_variants_barcode on local_variants(barcode);
    create index if not exists idx_variants_name on local_variants(name);

    create table if not exists local_exchange_rates(
      id text primary key,
      from_currency text not null,
      to_currency text not null,
      rate numeric not null,
      is_active integer not null default 1,
      updated_by text,
      created_at text not null,
      updated_at text not null
    );
    create unique index if not exists uq_fx_pair on local_exchange_rates(upper(from_currency), upper(to_currency));

    create table if not exists local_stock(
      tenant_id text not null, warehouse_id text not null, variant_id text not null,
      on_hand_qty numeric not null default 0, updated_at text,
      primary key(tenant_id, warehouse_id, variant_id)
    );

    create table if not exists local_sales(
      id text primary key, tenant_id text, branch_id text, warehouse_id text, shift_id text,
      local_invoice_no text, currency_code text, exchange_rate numeric, note text,
      allow_negative integer default 0, payload_json text not null, status text not null,
      created_at text not null, synced_at text, server_result_json text, error text
    );

    create table if not exists sync_outbox(
      id text primary key, event_type text not null, entity_id text not null, payload_json text not null,
      created_at text not null, status text not null default 'pending', attempts integer not null default 0,
      last_error text, last_attempt_at text
    );
    create index if not exists idx_outbox_status on sync_outbox(status, created_at);

    create table if not exists sync_state(key text primary key, value text not null);

    create table if not exists conflicts(
      id text primary key, kind text not null, ref_id text, message text not null, details_json text,
      created_at text not null, resolved_at text, resolution_note text
    );

    create table if not exists local_shifts(
      id text primary key, tenant_id text, branch_id text, terminal_id text, opening_cash numeric,
      closing_cash numeric, status text not null, note text, opened_at text, closed_at text, synced_at text, error text, server_shift_id text
    );

    create table if not exists local_web_orders(
      id text primary key, tenant_id text, source text, status text not null default 'new',
      customer_name text, customer_phone text, customer_address text, note text,
      currency_code text, total numeric default 0, payload_json text, created_at text,
      pulled_at text, processed_at text, local_sale_id text
    );
    create table if not exists local_web_order_lines(
      id text primary key, order_id text not null, variant_id text, sku text, barcode text,
      name text, qty numeric, unit_price numeric, line_total numeric
    );
    create index if not exists idx_web_orders_status on local_web_orders(status, created_at desc);
  `);
  // lightweight migrations for existing DBs
  for (const sql of [
    "alter table conflicts add column resolution_note text",
    "alter table local_shifts add column server_shift_id text",
    "alter table local_users add column synced_at text",
    "alter table activity_logs add column synced_at text",
    "alter table local_variants add column pricing_mode text default 'fixed'",
    "alter table local_variants add column fx_price numeric",
    "alter table local_variants add column fx_currency text",
    "alter table local_variants add column rounding_rule text",
    "alter table local_sales add column pricing_snapshot_json text",
  ]) { try { db.exec(sql); } catch {} }
  ensureModuleSchema(db);
  // stable schema version marker
  q.setMeta(db, "schema_version", "3");
}

export function transaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch {}
    throw e;
  }
}

export const q = {
  getMeta(db, key) { return db.prepare("select value from meta where key=?").get(key)?.value ?? null; },
  setMeta(db, key, value) { db.prepare("insert into meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value").run(key, String(value)); },
};
