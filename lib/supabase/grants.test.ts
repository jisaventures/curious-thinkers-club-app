import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync(
  new URL("../../supabase/migrations/20261202120000_service_role_table_grants.sql", import.meta.url),
  "utf8",
).toLowerCase();

const tables = [
  "accounts",
  "children",
  "packs",
  "steps",
  "pack_ownership",
  "step_progress",
  "points_ledger",
  "certificates",
  "submissions",
  "reward_codes",
  "prizes",
  "shopify_events",
  "pack_reminders",
  "dashboard_banners",
  "shopify_owned_packs",
  "shopify_customer_sessions",
];

test("service_role can read and write every app table and its sequences", () => {
  for (const table of tables) {
    assert.match(sql, new RegExp(`grant select, insert, update, delete on public\\.${table} to service_role`));
  }
  assert.match(sql, /grant usage, select on all sequences in schema public to service_role/);
});

test("signed-in members can read owned packs and cannot write them", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261202140000_owned_packs_read.sql", import.meta.url), "utf8").toLowerCase();
  assert.match(sql, /grant select on public\.shopify_owned_packs to authenticated/);
  assert.equal(/grant (insert|update|delete|all)/.test(sql), false);
  assert.equal(sql.includes("to anon"), false);
});

test("ownership policies keep a member on their own rows", () => {
  const init = readFileSync(new URL("../../supabase/migrations/20261120143000_init.sql", import.meta.url), "utf8");
  const shop = readFileSync(new URL("../../supabase/migrations/20261130120000_shopify_customer.sql", import.meta.url), "utf8");
  assert.match(init, /policy ownership_select[\s\S]*account_id = auth\.uid\(\)/);
  assert.match(init, /policy children_all[\s\S]*account_id = auth\.uid\(\)/);
  assert.match(shop, /policy shopify_owned_packs_select[\s\S]*account_id = auth\.uid\(\)/);
});

test("dashboard readers get select grants and the session table stays closed", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261202160000_dashboard_read_grants.sql", import.meta.url), "utf8").toLowerCase();
  for (const table of ["pack_ownership", "packs", "shopify_owned_packs", "children", "step_progress", "dashboard_banners", "pack_reminders"]) {
    assert.match(sql, new RegExp(`grant select(?:, insert(?:, update, delete)?)? on public\\.${table} to authenticated`));
  }
  assert.match(sql, /revoke all on public\.shopify_customer_sessions from anon, authenticated/);
  assert.equal(/grant [^;]*shopify_customer_sessions to (anon|authenticated)/.test(sql), false);
  assert.match(sql, /grant select, insert, update, delete on public\.shopify_customer_sessions to service_role/);
});

test("shop session tokens stay closed to anon and authenticated", () => {
  assert.match(sql, /alter table public\.shopify_customer_sessions enable row level security/);
  assert.match(sql, /revoke all on public\.shopify_customer_sessions from anon, authenticated/);
  assert.equal(sql.includes("disable row level security"), false);
  assert.equal(/grant [^;]*shopify_customer_sessions[^;]*to (anon|authenticated)/.test(sql), false);
  assert.equal(/to anon\b/.test(sql), false);
  assert.equal(/to authenticated\b/.test(sql), false);
});
