-- Shopify is the source of truth for which products are quest packs.
-- shopify_product_id is the stable key. shopify_handle follows renames.

alter table public.packs
  add column if not exists shopify_handle text,
  add column if not exists shopify_image_url text,
  add column if not exists shopify_status text;

create unique index if not exists packs_shopify_product_id_uidx
  on public.packs (shopify_product_id)
  where shopify_product_id is not null;

create unique index if not exists packs_shopify_handle_uidx
  on public.packs (shopify_handle)
  where shopify_handle is not null;

alter table public.packs enable row level security;

grant select on public.packs to authenticated;
grant select, insert, update, delete on public.packs to service_role;

revoke all on public.shopify_customer_sessions from anon, authenticated;
