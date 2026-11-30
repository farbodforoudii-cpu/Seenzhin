-- Decision 37, brand photos from the app: run once in the Supabase SQL Editor of project kqldulgljqrpwrndiwgc.
-- Replaces one function (seenzhin_site_catalog) so the site also gets the brand photos Servin adds in the app.
-- No table changes, no data changes. Safe to run again. Tested in a rolled-back block.
begin;

-- App → website: the public source the site's scheduled sync reads (decision 24). Only products marked «روی سایت نشان بده»,
-- public fields, approved price, sale counts without customers, photos; from decision 33 also collection, single earring price,
-- sizes, and the site-wide collections and preparation time; from decision 37 also sales role, size, clasp, panel width and
-- height, and the shipping / exchange / services / packaging texts Servin switched on (never a draft that is off);
-- and the brand photos Servin added in the app (photo ids per slot, with their data when p_photos).
create or replace function public.seenzhin_site_catalog(p_photos boolean default true)
returns jsonb language sql stable security definer set search_path = '' as $function$
  with sp as (select '9d311a45-25c3-4c2d-8774-5e21deeba75c'::uuid as id),
  prod as (
    select e.data->'value' v
    from public.eco_items e, sp
    where e.app = 'seenzhin' and e.space_id = sp.id and e.kind = 'product'
      and coalesce(e.data->>'deleted', 'false') <> 'true'
      and coalesce((e.data->'value'->>'onSite')::boolean, false)
  ),
  inv as (
    select e.data->'value' v
    from public.eco_items e, sp
    where e.app = 'seenzhin' and e.space_id = sp.id and e.kind = 'invoice'
      and coalesce(e.data->>'deleted', 'false') <> 'true'
  ),
  inv_tot as (
    select v,
      greatest(0, coalesce((select sum(coalesce((x->>'price')::numeric, 0) * coalesce((x->>'qty')::numeric, 1)) from jsonb_array_elements(coalesce(v->'items', '[]'::jsonb)) x), 0)
        - coalesce((v->>'discount')::numeric, 0) + coalesce((v->>'shipping')::numeric, 0)) as total,
      coalesce((v->>'paid')::numeric, 0) as paid
    from inv
  ),
  sales as (
    select it->>'productId' as pid, coalesce((it->>'qty')::int, 1) as qty,
      (t.total > 0 and t.paid >= t.total) as paid, coalesce(t.v->'paidAt', t.v->'date') as at
    from inv_tot t, jsonb_array_elements(coalesce(t.v->'items', '[]'::jsonb)) it
    where it->>'productId' in (select v->>'id' from prod)
  ),
  -- decision 37: brand photos for the site (Settings → brandPhotos: { slot: [photo id, …] }), known slots only
  brand as (
    select b.key as slot, b.value as ids
    from public.eco_items e, sp, jsonb_each(coalesce(e.data->'value'->'brandPhotos', '{}'::jsonb)) b
    where e.app = 'seenzhin' and e.space_id = sp.id and e.id = 's:kv:settings'
      and b.key in ('hero', 'ashna', 'packaging', 'process', 'style', 'about') and jsonb_typeof(b.value) = 'array'
  ),
  photo_ids as (
    select distinct jsonb_array_elements_text(coalesce(v->'photos', '[]'::jsonb)) as pid from prod
    union select x from brand, jsonb_array_elements_text(brand.ids) x
  )
  select jsonb_build_object(
    'app', 'seenzhin', 'kind', 'site-source', 'v', 1, 'at', now(),
    'suppliers', (select e.data->'value'->'suppliers' from public.eco_items e, sp where e.app = 'seenzhin' and e.space_id = sp.id and e.id = 's:kv:settings'),
    -- decision 33: collections (only id, name, text, status) and the preparation range
    'collections', (select coalesce(jsonb_agg(jsonb_build_object('id', c->'id', 'name', c->'name', 'desc', c->'desc', 'status', c->'status')), '[]'::jsonb)
      from public.eco_items e, sp, jsonb_array_elements(coalesce(e.data->'value'->'collections', '[]'::jsonb)) c
      where e.app = 'seenzhin' and e.space_id = sp.id and e.id = 's:kv:settings'),
    'prep', (select e.data->'value'->'prep' from public.eco_items e, sp where e.app = 'seenzhin' and e.space_id = sp.id and e.id = 's:kv:settings'),
    -- decision 37: only the policy parts that are switched on, text only
    'policy', (select coalesce(jsonb_object_agg(k.key, left(k.value->>'text', 600)), '{}'::jsonb)
      from public.eco_items e, sp, jsonb_each(coalesce(e.data->'value'->'policy', '{}'::jsonb)) k
      where e.app = 'seenzhin' and e.space_id = sp.id and e.id = 's:kv:settings'
        and k.key in ('shipping', 'exchange', 'services', 'packaging')
        and jsonb_typeof(k.value) = 'object' and coalesce((k.value->>'on')::boolean, false)
        and coalesce(btrim(k.value->>'text'), '') <> ''),
    'brandPhotos', coalesce((select jsonb_object_agg(slot, ids) from brand), '{}'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v->'id', 'title', v->'title', 'desc', v->'desc', 'cat', v->'cat', 'sub', v->'sub', 'material', v->'material',
        'weight', v->'weight', 'photos', v->'photos', 'onSite', true,
        'approved', case when v->'approved'->'price' is not null then jsonb_build_object('price', v->'approved'->'price') end,
        'stock', v->'stock', 'stockAt', v->'stockAt', 'status', v->'status', 'createdAt', v->'createdAt',
        'collection', v->'collection', 'single', v->'single', 'sizes', v->'sizes',
        'role', v->'role', 'dims', v->'dims', 'clasp', v->'clasp', 'w', v->'w', 'h', v->'h')
      order by (v->>'createdAt')::numeric desc nulls last) from prod), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('productId', pid, 'qty', qty, 'paid', paid, 'at', at)) from sales), '[]'::jsonb),
    'photos', case when p_photos then coalesce((
      select jsonb_object_agg(e.data->>'key', e.data->'value')
      from public.eco_items e, sp
      where e.app = 'seenzhin' and e.space_id = sp.id and e.kind = 'photo'
        and coalesce(e.data->>'deleted', 'false') <> 'true'
        and e.data->>'key' in (select pid from photo_ids)), '{}'::jsonb) else '{}'::jsonb end
  );
$function$;
revoke all on function public.seenzhin_site_catalog(boolean) from public;
grant execute on function public.seenzhin_site_catalog(boolean) to anon, authenticated;

commit;
