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
