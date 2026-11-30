create unique index if not exists accounts_shopify_customer_id_unique
  on public.accounts (shopify_customer_id)
  where shopify_customer_id is not null;

create table if not exists public.shopify_customer_sessions (
  account_id uuid primary key references public.accounts (id) on delete cascade,
  customer_gid text not null unique,
  shopify_sub text not null,
  access_token text not null,
  access_expires_at timestamptz not null,
  refresh_token text not null,
  id_token text not null,
  synced_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.shopify_customer_sessions enable row level security;
revoke all on public.shopify_customer_sessions from anon, authenticated;

create table if not exists public.shopify_owned_packs (
  account_id uuid not null references public.accounts (id) on delete cascade,
  handle text not null,
  product_id text not null,
  order_name text,
  owned_since timestamptz,
  status text not null default 'owned' check (status in ('owned', 'processing')),
  synced_at timestamptz not null default now(),
  primary key (account_id, handle)
);

alter table public.shopify_owned_packs enable row level security;

create policy shopify_owned_packs_select on public.shopify_owned_packs
  for select to authenticated
  using (account_id = auth.uid() or public.is_admin());
