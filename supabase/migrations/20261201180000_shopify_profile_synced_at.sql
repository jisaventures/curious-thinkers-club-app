alter table public.shopify_customer_sessions
  add column if not exists profile_synced_at timestamptz;
