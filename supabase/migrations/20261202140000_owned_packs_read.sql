-- The club reads shopify_owned_packs with the signed-in user.
-- The table was created after the original grant to authenticated,
-- so select was denied even though the row policy exists.
-- Writes stay on service_role. Tokens are not in this table.

grant select on public.shopify_owned_packs to authenticated;

alter table public.shopify_owned_packs enable row level security;
