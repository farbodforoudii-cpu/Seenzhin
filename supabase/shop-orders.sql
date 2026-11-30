-- Shop orders (SHOP-PLAN.md stages 3 and 4, decision 34): cart → order → card-to-card payment → receipt → Servin.
-- An order is a «request» record (type 'order') in Seen Zhin's account, so both phones get it by their normal sync.
-- The server writes it once; after that only the app changes it (stage, tracking code, rejected receipt).
-- A receipt is its own «receipt» record, written only by the server: the two never overwrite each other.
-- Prices come from the products themselves (approved price, single earring price), never from the browser.
-- Card, Sheba, holder and the shipping rates are Servin's settings in the app (settings.shop), never in the repo.

create or replace function public.shop_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select e.data->'value'->'shop' from public.eco_items e
    where e.space_id = '9d311a45-25c3-4c2d-8774-5e21deeba75c' and e.app = 'seenzhin' and e.id = 's:kv:settings'), '{}'::jsonb);
$$;

-- A whole number of toman from a settings value, or null.
create or replace function public.shop_num(j jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'number' and (j::text)::numeric >= 0 then round((j::text)::numeric) end;
$$;

-- Paying on the site is open only when Servin switched it on and the card, holder and both shipping rates are set.
create or replace function public.shop_open(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(s->>'open', '') = 'true' and coalesce(s->>'card', '') ~ '^[0-9]{16}$'
    and length(btrim(coalesce(s->>'holder', ''))) >= 2
    and public.shop_num(s->'shipTehran') is not null and public.shop_num(s->'shipOther') is not null;
$$;

-- Public: whether the site takes orders, and the shipping rates (never the card).
create or replace function public.shop_terms() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('open', public.shop_open(s),
    'ship', jsonb_build_object('tehran', public.shop_num(s->'shipTehran'), 'other', public.shop_num(s->'shipOther'), 'freeOver', public.shop_num(s->'freeOver')))
  from (select public.shop_settings() s) t;
$$;

-- What the customer sees of one order. Status: the app's stage once Servin acted; before that, a receipt newer than
-- the last rejection means «review». The card is shown only while the order waits for payment.
create or replace function public.shop_view(o jsonb, s jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with r as (
    select e.data->'value' v from public.eco_items e
    where e.space_id = '9d311a45-25c3-4c2d-8774-5e21deeba75c' and e.app = 'seenzhin' and e.kind = 'receipt'
      and e.data->'value'->>'orderId' = o->>'id' and coalesce(e.data->>'deleted', 'false') <> 'true'),
  st as (
    select case
      when o->>'stage' in ('paid', 'making', 'shipped', 'delivered', 'cancelled') then o->>'stage'
      when (select max(v->>'at') from r) > coalesce(o->>'rejectedAt', '') then 'review'
      when o->>'rejectedAt' is not null then 'rejected'
      else 'await' end as status)
  select jsonb_build_object('id', o->>'id', 'code', o->>'code', 'items', o->'items', 'subtotal', o->'subtotal',
    'shipping', o->'shipping', 'total', o->'total', 'region', o->'region', 'address', o->'address', 'note', o->'note',
    'createdAt', o->'createdAt', 'status', st.status, 'times', coalesce(o->'stageAt', '{}'::jsonb),
    'tracking', o->'tracking', 'rejectNote', case when st.status = 'rejected' then o->'rejectNote' end,
    'receipts', (select coalesce(jsonb_agg(jsonb_build_object('at', v->'at', 'amount', v->'amount', 'ref', v->'ref') order by v->>'at'), '[]'::jsonb) from r),
    'pay', case when st.status in ('await', 'rejected') then jsonb_build_object('card', s->>'card', 'sheba', s->>'sheba', 'holder', s->>'holder', 'bank', s->>'bank') end)
  from st;
$$;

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

-- The customer's own orders, newest first (at most 30).
create or replace function public.shop_orders(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.shop_customers := public.shop_who(p_token); s jsonb := public.shop_settings();
begin
  return (select coalesce(jsonb_agg(public.shop_view(v, s) order by v->>'createdAt' desc), '[]'::jsonb) from (
    select e.data->'value' v from public.eco_items e
    where e.space_id = '9d311a45-25c3-4c2d-8774-5e21deeba75c' and e.app = 'seenzhin' and e.kind = 'request'
      and e.data->'value'->>'type' = 'order' and e.data->'value'->>'customerId' = c.id::text
      and coalesce(e.data->>'deleted', 'false') <> 'true' and coalesce(e.data->'value'->>'status', 'new') <> 'spam'
    order by e.data->'value'->>'createdAt' desc limit 30) t);
end $$;

-- A receipt for one of the customer's orders: amount, tracking number of the transfer, and a photo (JPEG made small
-- on the phone). Accepted while the order waits for payment or its receipt is being checked.
create or replace function public.shop_receipt(p_token text, p_order text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sp constant uuid := '9d311a45-25c3-4c2d-8774-5e21deeba75c';
  c public.shop_customers := public.shop_who(p_token);
  s jsonb := public.shop_settings(); o jsonb; st text; n int; rid text; ts timestamptz := clock_timestamp(); at text;
  amt text := translate(regexp_replace(coalesce(p->>'amount', ''), '[\s,٬،]', '', 'g'), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789');
  ref text := translate(regexp_replace(coalesce(p->>'ref', ''), '\s', '', 'g'), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789');
  img text := coalesce(p->>'image', '');
begin
  if coalesce(p_order, '') !~ '^o[0-9a-f]{32}$' then raise exception 'no order'; end if;
  select e.data->'value' into o from public.eco_items e
    where e.space_id = sp and e.app = 'seenzhin' and e.kind = 'request' and e.id = 's:request:' || p_order
      and e.data->'value'->>'customerId' = c.id::text and coalesce(e.data->>'deleted', 'false') <> 'true';
  if o is null then raise exception 'no order'; end if;
  st := public.shop_view(o, s)->>'status';
  if st not in ('await', 'rejected', 'review') then return jsonb_build_object('error', 'not waiting'); end if;
  if amt !~ '^[0-9]{1,12}$' or amt::numeric <= 0 then raise exception 'bad amount'; end if;
  if ref !~ '^[0-9A-Za-z-]{4,40}$' then raise exception 'bad ref'; end if;
  if length(img) > 1200000 or img !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then raise exception 'bad image'; end if;
  select count(*) into n from public.eco_items e
    where e.space_id = sp and e.app = 'seenzhin' and e.kind = 'receipt' and e.data->'value'->>'orderId' = p_order and e.server_updated_at > ts - interval '1 day';
  if n >= 4 then return jsonb_build_object('error', 'too many receipts'); end if;
  select count(*) into n from public.eco_items e
    where e.space_id = sp and e.app = 'seenzhin' and e.kind = 'receipt' and e.server_updated_at > ts - interval '1 hour';
  if n >= 40 then raise exception 'busy, try later'; end if;
  rid := 'f' || replace(gen_random_uuid()::text, '-', '');
  at := to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  insert into public.eco_items (space_id, id, app, kind, data)
  values (sp, 's:receipt:' || rid, 'seenzhin', 'receipt', jsonb_build_object('id', 's:receipt:' || rid, 'kind', 'receipt', 'key', rid,
    'app', 'seenzhin', 'updatedAt', at, 'value', jsonb_build_object('id', rid, 'kind', 'receipt', 'orderId', p_order, 'code', o->'code',
      'amount', amt::numeric, 'ref', ref, 'image', img, 'total', o->'total', 'at', at)));
  return jsonb_build_object('order', public.shop_view(o, s));
end $$;

revoke all on function public.shop_settings(), public.shop_num(jsonb), public.shop_open(jsonb), public.shop_view(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.shop_terms(), public.shop_order(text, jsonb), public.shop_orders(text), public.shop_receipt(text, text, jsonb) from public;
grant execute on function public.shop_terms(), public.shop_order(text, jsonb), public.shop_orders(text), public.shop_receipt(text, text, jsonb) to anon, authenticated;
