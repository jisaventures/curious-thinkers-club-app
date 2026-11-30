-- Remap Shopify product and variant ids after the store moved from
-- curious-thinkers-club.myshopify.com (79022587978) to czthzf-tx.myshopify.com (112645734791).
-- Handles did not change. The removed Ancient Egyptians 3-pack and 5-pack variants are cleared.

create temporary table shopify_id_map (
  old_id text primary key,
  new_id text not null
) on commit drop;

insert into shopify_id_map (old_id, new_id) values
  ('15514454065226', '16749174555015'),
  ('gid://shopify/Product/15514454065226', 'gid://shopify/Product/16749174555015'),
  ('15514454655050', '16749176521095'),
  ('gid://shopify/Product/15514454655050', 'gid://shopify/Product/16749176521095'),
  ('15516581822538', '16749176979847'),
  ('gid://shopify/Product/15516581822538', 'gid://shopify/Product/16749176979847'),
  ('15516582019146', '16749176390023'),
  ('gid://shopify/Product/15516582019146', 'gid://shopify/Product/16749176390023'),
  ('15516582117450', '16749176258951'),
  ('gid://shopify/Product/15516582117450', 'gid://shopify/Product/16749176258951'),
  ('15516582215754', '16749176816007'),
  ('gid://shopify/Product/15516582215754', 'gid://shopify/Product/16749176816007'),
  ('15516582346826', '16749176586631'),
  ('gid://shopify/Product/15516582346826', 'gid://shopify/Product/16749176586631'),
  ('15516582543434', '16749174653319'),
  ('gid://shopify/Product/15516582543434', 'gid://shopify/Product/16749174653319'),
  ('15516582641738', '16749176684935'),
  ('gid://shopify/Product/15516582641738', 'gid://shopify/Product/16749176684935'),
  ('15516582707274', '16749177012615'),
  ('gid://shopify/Product/15516582707274', 'gid://shopify/Product/16749177012615'),
  ('15516582805578', '16749174620551'),
  ('gid://shopify/Product/15516582805578', 'gid://shopify/Product/16749174620551'),
  ('15516583034954', '16749174718855'),
  ('gid://shopify/Product/15516583034954', 'gid://shopify/Product/16749174718855'),
  ('15516583133258', '16749176783239'),
  ('gid://shopify/Product/15516583133258', 'gid://shopify/Product/16749176783239'),
  ('15516583264330', '16749176095111'),
  ('gid://shopify/Product/15516583264330', 'gid://shopify/Product/16749176095111'),
  ('15516583329866', '16749177209223'),
  ('gid://shopify/Product/15516583329866', 'gid://shopify/Product/16749177209223'),
  ('15519649628234', '16749174817159'),
  ('gid://shopify/Product/15519649628234', 'gid://shopify/Product/16749174817159'),
  ('15520576536650', '16749174784391'),
  ('gid://shopify/Product/15520576536650', 'gid://shopify/Product/16749174784391'),
  ('68198142410826', '68367111717255'),
  ('gid://shopify/ProductVariant/68198142410826', 'gid://shopify/ProductVariant/68367111717255'),
  ('68198153355338', '68367116206471'),
  ('gid://shopify/ProductVariant/68198153355338', 'gid://shopify/ProductVariant/68367116206471'),
  ('68225736736842', '68367116370311'),
  ('gid://shopify/ProductVariant/68225736736842', 'gid://shopify/ProductVariant/68367116370311'),
  ('68225743323210', '68367116140935'),
  ('gid://shopify/ProductVariant/68225743323210', 'gid://shopify/ProductVariant/68367116140935'),
  ('68225745977418', '68367116075399'),
  ('gid://shopify/ProductVariant/68225745977418', 'gid://shopify/ProductVariant/68367116075399'),
  ('68225747353674', '68367116337543'),
  ('gid://shopify/ProductVariant/68225747353674', 'gid://shopify/ProductVariant/68367116337543'),
  ('68225751318602', '68367116239239'),
  ('gid://shopify/ProductVariant/68225751318602', 'gid://shopify/ProductVariant/68367116239239'),
  ('68225756627018', '68367113912711'),
  ('gid://shopify/ProductVariant/68225756627018', 'gid://shopify/ProductVariant/68367113912711'),
  ('68225759281226', '68367116272007'),
  ('gid://shopify/ProductVariant/68225759281226', 'gid://shopify/ProductVariant/68367116272007'),
  ('68225760624714', '68367116403079'),
  ('gid://shopify/ProductVariant/68225760624714', 'gid://shopify/ProductVariant/68367116403079'),
  ('68225763278922', '68367113879943'),
  ('gid://shopify/ProductVariant/68225763278922', 'gid://shopify/ProductVariant/68367113879943'),
  ('68225771176010', '68367113945479'),
  ('gid://shopify/ProductVariant/68225771176010', 'gid://shopify/ProductVariant/68367113945479'),
  ('68225773830218', '68367116304775'),
  ('gid://shopify/ProductVariant/68225773830218', 'gid://shopify/ProductVariant/68367116304775'),
  ('68225777795146', '68367116042631'),
  ('gid://shopify/ProductVariant/68225777795146', 'gid://shopify/ProductVariant/68367116042631'),
  ('68225779138634', '68367116599687'),
  ('gid://shopify/ProductVariant/68225779138634', 'gid://shopify/ProductVariant/68367116599687'),
  ('68250618069066', '68367114011015'),
  ('gid://shopify/ProductVariant/68250618069066', 'gid://shopify/ProductVariant/68367114011015'),
  ('68264053276746', '68367113978247'),
  ('gid://shopify/ProductVariant/68264053276746', 'gid://shopify/ProductVariant/68367113978247');

update public.packs
set shopify_product_id = null
where shopify_product_id in (
  '68198142443594',
  '68198142476362',
  'gid://shopify/ProductVariant/68198142443594',
  'gid://shopify/ProductVariant/68198142476362'
);

update public.packs as pack
set shopify_product_id = mapped.new_id
from shopify_id_map as mapped
where pack.shopify_product_id = mapped.old_id;

update public.shopify_owned_packs as owned
set product_id = mapped.new_id
from shopify_id_map as mapped
where owned.product_id = mapped.old_id;

update public.shopify_events as event
set product_ids = next.ids
from (
  select
    source.id,
    coalesce(
      array_agg(coalesce(mapped.new_id, item.id) order by item.ord) filter (
        where item.id not in (
          '68198142443594',
          '68198142476362',
          'gid://shopify/ProductVariant/68198142443594',
          'gid://shopify/ProductVariant/68198142476362'
        )
      ),
      '{}'::text[]
    ) as ids
  from public.shopify_events as source
  cross join lateral unnest(source.product_ids) with ordinality as item(id, ord)
  left join shopify_id_map as mapped on mapped.old_id = item.id
  group by source.id
) as next
where event.id = next.id
  and event.product_ids is distinct from next.ids;
