import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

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

    create table if not exists local_variants(
      id text primary key, tenant_id text, product_id text, name text, sku text, barcode text,
      unit_id text, price numeric, currency_code text, is_active integer default 1, updated_at text
    );
    create index if not exists idx_variants_barcode on local_variants(barcode);
    create index if not exists idx_variants_name on local_variants(name);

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

    create table if not exists sync_state(
      key text primary key, value text not null
    );

    create table if not exists conflicts(
      id text primary key, kind text not null, ref_id text, message text not null, details_json text,
      created_at text not null, resolved_at text, resolution_note text
    );

    create table if not exists local_shifts(
      id text primary key, tenant_id text, branch_id text, terminal_id text, opening_cash numeric,
      closing_cash numeric, status text not null, note text, opened_at text, closed_at text, synced_at text, error text, server_shift_id text
    );
  `);
  // lightweight migration for existing DBs
  for (const sql of [
    "alter table conflicts add column resolution_note text",
    "alter table local_shifts add column server_shift_id text",
  ]) { try { db.exec(sql); } catch {} }
}

export const q = {
  getMeta(db, key) { return db.prepare("select value from meta where key=?").get(key)?.value ?? null; },
  setMeta(db, key, value) { db.prepare("insert into meta(key,value) values(?,?) on conflict(key) do update set value=excluded.value").run(key, String(value)); },
};
