-- Seen Zhin's own Supabase project (kqldulgljqrpwrndiwgc, from 1405/09/08, SHOP-PLAN.md decision 7).
-- Same sync model as the shared ecosystem project: tables closed to direct access, reached only through functions
-- that need the space key (the phones' sync code; only its SHA-256 is stored).
create table public.eco_spaces (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null unique,
  created_at timestamptz not null default now()
);
create table public.eco_items (
  space_id uuid not null references public.eco_spaces(id),
  id text not null,
  app text not null,
  kind text not null,
  data jsonb not null,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (space_id, id)
);
create index eco_items_pull on public.eco_items (space_id, app, server_updated_at);
alter table public.eco_spaces enable row level security;
alter table public.eco_items enable row level security;
revoke all on public.eco_spaces, public.eco_items from anon, authenticated;

create or replace function public.eco_space(p_key text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.eco_spaces where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
$$;

create or replace function public.eco_create_space(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_key is null or length(p_key) < 24 then raise exception 'sync key too short'; end if;
  insert into public.eco_spaces (key_hash) values (encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))
  on conflict (key_hash) do nothing;
  return true;
end $$;

create or replace function public.eco_pull(p_key text, p_app text, p_after timestamptz default null, p_limit int default 500)
returns table(data jsonb, server_updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare s uuid := public.eco_space(p_key);
begin
  if s is null then raise exception 'unknown sync key'; end if;
  return query
    select i.data, i.server_updated_at from public.eco_items i
    where i.space_id = s and i.app = p_app and (p_after is null or i.server_updated_at > p_after)
    order by i.server_updated_at
    limit least(greatest(p_limit, 1), 1000);
end $$;

create or replace function public.eco_push(p_key text, p_app text, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare s uuid := public.eco_space(p_key); n int;
begin
  if s is null then raise exception 'unknown sync key'; end if;
  insert into public.eco_items (space_id, id, app, kind, data)
  select s, r->>'id', p_app, r->>'kind', r from jsonb_array_elements(p_rows) r
  on conflict (space_id, id) do update
    set data = excluded.data, kind = excluded.kind, server_updated_at = clock_timestamp()
    where public.eco_items.data->>'updatedAt' <= excluded.data->>'updatedAt';
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.eco_space(text) from public, anon, authenticated;
revoke all on function public.eco_create_space(text), public.eco_pull(text, text, timestamptz, int), public.eco_push(text, text, jsonb) from public;
grant execute on function public.eco_create_space(text), public.eco_pull(text, text, timestamptz, int), public.eco_push(text, text, jsonb) to anon, authenticated;
