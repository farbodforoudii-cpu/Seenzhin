-- Website → app: one request from the site's forms (docs/SITE-CONTRACT.md §2), stored as a «request» record in the
-- Seen Zhin account so both phones get it through their normal sync. Anyone may call it; it can only ever add a new
-- request: fixed account, fixed kind, server-made id (no overwrite), strict fields and lengths, spam limits.
create or replace function public.seenzhin_site_request(p_req jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sp constant uuid := '9d311a45-25c3-4c2d-8774-5e21deeba75c';
  t text := coalesce(p_req->>'type', '');
  nm text := btrim(coalesce(p_req->>'name', ''));
  ph text := regexp_replace(coalesce(p_req->>'phone', ''), '[\s\-()]', '', 'g');
  ig text := regexp_replace(btrim(coalesce(p_req->>'insta', '')), '^@', '');
  msg text := btrim(coalesce(p_req->>'message', ''));
  bud text := btrim(coalesce(p_req->>'budget', ''));
  pid text := nullif(btrim(coalesce(p_req->>'productId', '')), '');
  n int; rid text; ts timestamptz := clock_timestamp(); iso text;
begin
  if jsonb_typeof(p_req) is distinct from 'object' then raise exception 'not a request'; end if;
  if t not in ('custom', 'question', 'buy') then raise exception 'bad type'; end if;
  if length(nm) < 1 or length(nm) > 80 then raise exception 'bad name'; end if;
  if ph <> '' and ph !~ '^(\+|00)?[0-9]{8,15}$' then raise exception 'bad phone'; end if;
  if ig <> '' and ig !~ '^[A-Za-z0-9._]{1,30}$' then raise exception 'bad instagram'; end if;
  if ph = '' and ig = '' then raise exception 'no contact'; end if;
  if length(msg) > 2000 or length(bud) > 60 then raise exception 'too long'; end if;
  if pid is not null and pid !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'bad product'; end if;
  -- Spam limits: at most 20 requests an hour in all, 5 a day from one phone or Instagram.
  select count(*) into n from public.eco_items
    where space_id = sp and app = 'seenzhin' and kind = 'request' and server_updated_at > ts - interval '1 hour';
  if n >= 20 then raise exception 'busy, try later'; end if;
  select count(*) into n from public.eco_items
    where space_id = sp and app = 'seenzhin' and kind = 'request' and server_updated_at > ts - interval '1 day'
      and ((ph <> '' and data->'value'->>'phone' = ph) or (ig <> '' and lower(data->'value'->>'insta') = lower(ig)));
  if n >= 5 then raise exception 'too many from this contact'; end if;
  rid := 'r' || replace(gen_random_uuid()::text, '-', '');
  iso := to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  insert into public.eco_items (space_id, id, app, kind, data)
  values (sp, 's:request:' || rid, 'seenzhin', 'request', jsonb_build_object(
    'id', 's:request:' || rid, 'kind', 'request', 'key', rid, 'app', 'seenzhin', 'updatedAt', iso,
    'value', jsonb_build_object('id', rid, 'kind', 'request', 'v', 1, 'type', t, 'productId', pid, 'name', nm,
      'phone', ph, 'insta', ig, 'message', msg, 'budget', bud, 'status', 'new', 'source', 'site',
      'createdAt', iso, 'updatedAt', iso)))
  on conflict do nothing;
  return jsonb_build_object('ok', true, 'id', rid);
end $$;

revoke all on function public.seenzhin_site_request(jsonb) from public;
grant execute on function public.seenzhin_site_request(jsonb) to anon, authenticated;
