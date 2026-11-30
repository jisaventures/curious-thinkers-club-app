-- Newer Supabase projects do not grant table privileges to service_role
-- when a table is created. The service role bypasses row level security,
-- but it still needs GRANT or Postgres returns 42501
-- (permission denied for table). The blanket grant in the initial
-- migration only covered tables that already existed.
--
-- shopify_customer_sessions holds access and refresh tokens. RLS stays
-- on, and anon/authenticated receive no privileges on it.

grant usage on schema public to service_role;

grant select, insert, update, delete on public.accounts to service_role;
grant select, insert, update, delete on public.children to service_role;
grant select, insert, update, delete on public.packs to service_role;
grant select, insert, update, delete on public.steps to service_role;
grant select, insert, update, delete on public.pack_ownership to service_role;
grant select, insert, update, delete on public.step_progress to service_role;
grant select, insert, update, delete on public.points_ledger to service_role;
grant select, insert, update, delete on public.certificates to service_role;
grant select, insert, update, delete on public.submissions to service_role;
grant select, insert, update, delete on public.reward_codes to service_role;
grant select, insert, update, delete on public.prizes to service_role;
grant select, insert, update, delete on public.shopify_events to service_role;
grant select, insert, update, delete on public.pack_reminders to service_role;
grant select, insert, update, delete on public.dashboard_banners to service_role;
grant select, insert, update, delete on public.shopify_owned_packs to service_role;
grant select, insert, update, delete on public.shopify_customer_sessions to service_role;

grant usage, select on all sequences in schema public to service_role;

alter table public.shopify_customer_sessions enable row level security;
alter table public.shopify_owned_packs enable row level security;
revoke all on public.shopify_customer_sessions from anon, authenticated;

alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;

alter default privileges in schema public
  grant usage, select on sequences to service_role;
