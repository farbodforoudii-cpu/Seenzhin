-- Decision 37 (brand review): run once in the Supabase SQL Editor of project kqldulgljqrpwrndiwgc.
-- Replaces three functions; no table changes, no data changes. Safe to run again. Tested in a rolled-back block.
-- 1) seenzhin_site_catalog: also sends sales role, size, clasp, panel width/height and the policy texts Servin switched on.
-- 2) seenzhin_site_signal: two more counts, «cart» and «checkout» (still nothing about the visitor).
-- 3) shop_order: an order can be a gift, with a short note (at most 200 characters).
begin;

-- App → website: the public source the site's scheduled sync reads (decision 24). Only products marked «روی سایت نشان بده»,
-- public fields, approved price, sale counts without customers, photos; from decision 33 also collection, single earring price,
-- sizes, and the site-wide collections and preparation time; from decision 37 also sales role, size, clasp, panel width and
-- height, and the shipping / exchange / services / packaging texts Servin switched on (never a draft that is off).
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
  photo_ids as (select distinct jsonb_array_elements_text(coalesce(v->'photos', '[]'::jsonb)) as pid from prod)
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

-- Website → app: demand signals (decision 28). One daily record of counts per product, kind «signal», in the Seen Zhin
-- account, so the app sees it through its normal sync. Only +1 to a known kind for a product that is on the site;
-- nothing about the visitor is stored (no IP, no cookie, no id). Decision 37 adds «cart» (added to the cart) and
-- «checkout» (started paying), so the app can show the buying funnel: viewed → cart → checkout → sold.
create or replace function public.seenzhin_site_signal(p_kind text, p_product text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  sp constant uuid := '9d311a45-25c3-4c2d-8774-5e21deeba75c';
  d text := to_char((now() at time zone 'Asia/Tehran')::date, 'YYYY-MM-DD');
  iso text := to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  cur int;
begin
  if p_kind not in ('view', 'save', 'ask', 'cart', 'checkout') then raise exception 'bad kind'; end if;
  if p_product is null or p_product !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'bad product'; end if;
  if not exists (select 1 from public.eco_items where space_id = sp and app = 'seenzhin' and kind = 'product'
      and data->>'key' = p_product and coalesce(data->>'deleted', 'false') <> 'true'
      and coalesce((data->'value'->>'onSite')::boolean, false)) then raise exception 'not on the site'; end if;
  select coalesce((data->'value'->'counts'->p_product->>p_kind)::int, 0) into cur
    from public.eco_items where space_id = sp and id = 's:signal:' || d;
  if coalesce(cur, 0) >= 5000 then return false; end if;   -- a ceiling per product, kind and day
  insert into public.eco_items (space_id, id, app, kind, data)
  values (sp, 's:signal:' || d, 'seenzhin', 'signal', jsonb_build_object('id', 's:signal:' || d, 'kind', 'signal', 'key', d,
    'app', 'seenzhin', 'updatedAt', iso, 'value', jsonb_build_object('id', d, 'kind', 'signal', 'day', d, 'updatedAt', iso,
      'counts', jsonb_build_object(p_product, jsonb_build_object(p_kind, 1)))))
  on conflict (space_id, id) do update set server_updated_at = clock_timestamp(), data = jsonb_set(jsonb_set(jsonb_set(
      public.eco_items.data, '{updatedAt}', to_jsonb(iso)), '{value,updatedAt}', to_jsonb(iso)),
      array['value', 'counts', p_product],
      coalesce(public.eco_items.data->'value'->'counts'->p_product, '{}'::jsonb)
        || jsonb_build_object(p_kind, coalesce((public.eco_items.data->'value'->'counts'->p_product->>p_kind)::int, 0) + 1));
  return true;
end $$;

revoke all on function public.seenzhin_site_signal(text, text) from public;
grant execute on function public.seenzhin_site_signal(text, text) to anon, authenticated;

create or replace function public.shop_order(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sp constant uuid := '9d311a45-25c3-4c2d-8774-5e21deeba75c';
  c public.shop_customers := public.shop_who(p_token);
  s jsonb := public.shop_settings();
  it jsonb; pv jsonb; lines jsonb := '[]'::jsonb; sub numeric := 0; pr numeric; q int; knd text; sz text; ship numeric;
  reg text := coalesce(p->>'region', ''); a jsonb := coalesce(p->'address', '{}'::jsonb);
  rcp text := btrim(coalesce(a->>'recipient', '')); rph text := public.shop_phone(a->>'phone');
  cty text := btrim(coalesce(a->>'city', '')); adr text := btrim(coalesce(a->>'address', ''));
  post text := translate(regexp_replace(coalesce(a->>'postal', ''), '[\s\-]', '', 'g'), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789');
  nt text := btrim(coalesce(p->>'note', ''));
  gift boolean := coalesce(p->>'gift', '') = 'true'; gnote text := case when coalesce(p->>'gift', '') = 'true' then btrim(coalesce(p->>'giftNote', '')) else '' end;   -- decision 37
  n int; rid text; cd text; ts timestamptz := clock_timestamp(); at text; msg text; o jsonb;
begin
  if not public.shop_open(s) then return jsonb_build_object('error', 'closed'); end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 10 then raise exception 'bad items'; end if;
  if reg not in ('tehran', 'other') then raise exception 'bad region'; end if;
  if length(rcp) not between 2 and 80 then raise exception 'bad recipient'; end if;
  if rph is null then raise exception 'bad phone'; end if;
  if length(cty) not between 2 and 40 then raise exception 'bad city'; end if;
  if length(adr) not between 10 and 300 then raise exception 'bad address'; end if;
  if post !~ '^[0-9]{10}$' then raise exception 'bad postal'; end if;
  if length(nt) > 500 then raise exception 'too long'; end if;
  if length(gnote) > 200 then raise exception 'too long'; end if;
  -- Limits: three unpaid orders per customer, thirty new orders an hour in all.
  select count(*) into n from public.eco_items e
    where e.space_id = sp and e.app = 'seenzhin' and e.kind = 'request' and e.data->'value'->>'type' = 'order'
      and e.data->'value'->>'customerId' = c.id::text and coalesce(e.data->'value'->>'stage', 'await') = 'await'
      and coalesce(e.data->'value'->>'status', 'new') not in ('archived', 'spam') and coalesce(e.data->>'deleted', 'false') <> 'true';
  if n >= 3 then return jsonb_build_object('error', 'too many open'); end if;
  select count(*) into n from public.eco_items e
    where e.space_id = sp and e.app = 'seenzhin' and e.kind = 'request' and e.data->'value'->>'type' = 'order' and e.server_updated_at > ts - interval '1 hour';
  if n >= 30 then raise exception 'busy, try later'; end if;

  for it in select x from jsonb_array_elements(p->'items') x loop
    if coalesce(it->>'id', '') !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'bad items'; end if;
    select e.data->'value' into pv from public.eco_items e
      where e.space_id = sp and e.app = 'seenzhin' and e.kind = 'product' and e.id = 's:product:' || (it->>'id')
        and coalesce(e.data->>'deleted', 'false') <> 'true' and coalesce(e.data->'value'->>'onSite', '') = 'true';
    if pv is null then return jsonb_build_object('error', 'gone', 'id', it->>'id'); end if;
    knd := case when it->>'kind' = 'single' then 'single' else 'pair' end;
    pr := case when knd = 'single' then (case when pv->>'sub' = 'گوشواره' then public.shop_num(pv->'single') end)
      else public.shop_num(pv->'approved'->'price') end;
    if pr is null or pr <= 0 then return jsonb_build_object('error', 'no price', 'id', it->>'id'); end if;
    sz := nullif(btrim(coalesce(it->>'size', '')), '');
    if jsonb_typeof(pv->'sizes') = 'array' and jsonb_array_length(pv->'sizes') > 0 then
      if sz is null or not exists (select 1 from jsonb_array_elements(pv->'sizes') z where z->>'v' = sz) then
        return jsonb_build_object('error', 'size', 'id', it->>'id'); end if;
    else sz := null; end if;
    q := case when coalesce(it->>'qty', '1') ~ '^[0-9]{1,2}$' then least(greatest((it->>'qty')::int, 1), 3) else 1 end;
    lines := lines || jsonb_build_array(jsonb_build_object('productId', pv->>'id',
      'title', coalesce(nullif(btrim(pv->>'title'), ''), pv->>'sub', 'اثر'), 'kind', knd, 'size', sz, 'qty', q, 'price', pr,
      'made', coalesce(it->>'made', '') = 'true'));
    sub := sub + pr * q;
  end loop;

  ship := case when reg = 'tehran' then public.shop_num(s->'shipTehran') else public.shop_num(s->'shipOther') end;
  if coalesce(public.shop_num(s->'freeOver'), 0) > 0 and sub >= public.shop_num(s->'freeOver') then ship := 0; end if;
  -- A six-digit code the customer and Servin can say on the phone (not a secret: the token decides who sees it).
  loop
    cd := lpad(floor(random() * 1000000)::int::text, 6, '0');
    exit when not exists (select 1 from public.eco_items e where e.space_id = sp and e.app = 'seenzhin' and e.kind = 'request' and e.data->'value'->>'code' = cd);
  end loop;
  rid := 'o' || replace(gen_random_uuid()::text, '-', '');
  at := to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  -- The same order as plain text, for versions of the app that do not know orders yet.
  msg := 'سفارش ' || cd || E' از سایت\n' || (select string_agg('• ' || (l->>'title')
      || case when l->>'kind' = 'single' then '، لنگهٔ تک' else '' end || coalesce('، سایز ' || (l->>'size'), '')
      || case when (l->>'qty')::int > 1 then ' × ' || (l->>'qty') else '' end, E'\n') from jsonb_array_elements(lines) l)
    || E'\nجمع با ارسال: ' || (sub + ship)::text || ' تومان' || E'\nنشانی: ' || cty || '، ' || adr
    || case when gift then E'\nهدیه است' || coalesce(nullif(E'؛ یادداشت: ' || gnote, E'؛ یادداشت: '), '') else '' end;
  o := jsonb_build_object('id', rid, 'kind', 'request', 'v', 1, 'type', 'order', 'source', 'site', 'status', 'new', 'stage', 'await',
    'code', cd, 'customerId', c.id, 'name', c.name, 'phone', c.phone, 'insta', '', 'budget', '', 'productId', lines->0->>'productId',
    'message', msg, 'items', lines, 'subtotal', sub, 'shipping', ship, 'total', sub + ship, 'region', reg,
    'address', jsonb_build_object('recipient', rcp, 'phone', rph, 'city', cty, 'address', adr, 'postal', post),
    'note', nt, 'gift', gift, 'giftNote', gnote, 'createdAt', at, 'updatedAt', at);
  insert into public.eco_items (space_id, id, app, kind, data)
  values (sp, 's:request:' || rid, 'seenzhin', 'request', jsonb_build_object('id', 's:request:' || rid, 'kind', 'request', 'key', rid,
    'app', 'seenzhin', 'updatedAt', at, 'value', o));
  return jsonb_build_object('order', public.shop_view(o, s));
end $$;
revoke all on function public.shop_order(text, jsonb) from public;
grant execute on function public.shop_order(text, jsonb) to anon, authenticated;

commit;
