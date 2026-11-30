alter table public.shopify_customer_sessions
  add column if not exists shop_id text;
