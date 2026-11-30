-- Dashboard and My Group read these tables with the signed-in user.
-- Grants are table-wide; row policies keep each member on their own rows.
-- shopify_customer_sessions stays closed to anon and authenticated.

grant select on public.accounts to authenticated;
grant select, insert, update, delete on public.children to authenticated;
grant select on public.packs to authenticated;
grant select on public.steps to authenticated;
grant select on public.pack_ownership to authenticated;
grant select, insert, update, delete on public.step_progress to authenticated;
grant select on public.points_ledger to authenticated;
grant select on public.certificates to authenticated;
grant select, insert, update, delete on public.submissions to authenticated;
grant select on public.reward_codes to authenticated;
grant select on public.prizes to authenticated;
grant select on public.dashboard_banners to authenticated;
grant select, insert on public.pack_reminders to authenticated;
grant select on public.shopify_owned_packs to authenticated;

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
grant select, insert, update, delete on public.dashboard_banners to service_role;
grant select, insert, update, delete on public.pack_reminders to service_role;
grant select, insert, update, delete on public.shopify_owned_packs to service_role;
grant select, insert, update, delete on public.shopify_events to service_role;
grant select, insert, update, delete on public.shopify_customer_sessions to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.leaderboard_month() to authenticated;
grant execute on function public.leaderboard_roster() to authenticated;

alter table public.pack_ownership enable row level security;
alter table public.packs enable row level security;
alter table public.shopify_owned_packs enable row level security;
alter table public.children enable row level security;
alter table public.step_progress enable row level security;
alter table public.dashboard_banners enable row level security;
alter table public.shopify_customer_sessions enable row level security;

revoke all on public.shopify_customer_sessions from anon, authenticated;

-- Steps are readable for a pack the member owns, including a shop pack
-- matched by handle or product id before the ownership row is visible.
create policy steps_select_shop_pack on public.steps
  for select to authenticated
  using (
    exists (
      select 1
      from public.shopify_owned_packs owned
      join public.packs pack on pack.id = steps.pack_id
      where owned.account_id = auth.uid()
        and owned.status = 'owned'
        and (
          owned.handle = pack.slug
          or owned.product_id = pack.shopify_product_id
        )
    )
  );
