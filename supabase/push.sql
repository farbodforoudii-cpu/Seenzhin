-- Notifications on Servin's phones (decision 35): a new order, a receipt or a request from the site shows up as a
-- notification of the installed app (Web Push), without opening it. Free: Apple / Google push services, no messenger.
-- The signing key (VAPID) is made by the Edge Function «seenzhin-push» on first use and stays in push_keys;
-- it never appears in the repo. All three tables are closed to the site (RLS, no grants); only the function reads them.
create extension if not exists pg_net with schema extensions;

create table if not exists public.push_keys (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.push_subs (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  label text,
  created_at timestamptz not null default now(),
  last_ok timestamptz,
  fails int not null default 0
);
create table if not exists public.push_outbox (
  id bigserial primary key,
  title text not null,
  body text not null,
  url text not null default './?go=requests',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.push_keys enable row level security;
alter table public.push_subs enable row level security;
alter table public.push_outbox enable row level security;
revoke all on public.push_keys, public.push_subs, public.push_outbox from anon, authenticated;

-- A phone of Seen Zhin's account turns notifications on or off. Needs the account's sync key.
create or replace function public.push_subscribe(p_key text, p_sub jsonb, p_label text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare ep text := p_sub->>'endpoint'; k text := p_sub->'keys'->>'p256dh'; a text := p_sub->'keys'->>'auth';
begin
  if public.eco_space(p_key) is distinct from '9d311a45-25c3-4c2d-8774-5e21deeba75c'::uuid then raise exception 'unknown sync key'; end if;
  if ep !~ '^https://[A-Za-z0-9.-]+/' or length(ep) > 1000 or coalesce(k, '') !~ '^[A-Za-z0-9_=-]{40,200}$' or coalesce(a, '') !~ '^[A-Za-z0-9_=-]{8,60}$' then raise exception 'bad subscription'; end if;
  insert into public.push_subs (endpoint, p256dh, auth, label) values (ep, k, a, left(p_label, 40))
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label, fails = 0;
  delete from public.push_subs where fails >= 5;
  return true;
end $$;
create or replace function public.push_unsubscribe(p_key text, p_endpoint text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if public.eco_space(p_key) is distinct from '9d311a45-25c3-4c2d-8774-5e21deeba75c'::uuid then raise exception 'unknown sync key'; end if;
  delete from public.push_subs where endpoint = p_endpoint;
  return true;
end $$;
revoke all on function public.push_subscribe(text, jsonb, text), public.push_unsubscribe(text, text) from public;
grant execute on function public.push_subscribe(text, jsonb, text), public.push_unsubscribe(text, text) to anon, authenticated;

-- Toman with Persian digits and separators: 4250000 → «۴٬۲۵۰٬۰۰۰».
create or replace function public.push_money(n numeric) returns text
language sql immutable set search_path = '' as $$
  select translate(replace(to_char(round(coalesce(n, 0)), 'FM999,999,999,999'), ',', '٬'), '0123456789', '۰۱۲۳۴۵۶۷۸۹');
$$;

-- Only rows that are really new (the server's own inserts: site requests, orders, receipts); the phones' updates
-- are UPDATEs and never notify.
create or replace function public.push_on_item() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v jsonb := new.data->'value'; t text; b text;
begin
  if new.app <> 'seenzhin' or new.space_id <> '9d311a45-25c3-4c2d-8774-5e21deeba75c'::uuid then return null; end if;
  if new.kind = 'request' and v->>'type' = 'order' then
    t := 'سفارش تازه از سایت';
    b := coalesce(v->>'name', '') || '، ' || public.push_money((v->>'total')::numeric) || ' تومان؛ منتظر فیش';
  elsif new.kind = 'request' then
    t := case v->>'type' when 'custom' then 'سفارش اختصاصی تازه' when 'buy' then 'درخواست خرید از سایت' else 'سؤال از سایت' end;
    b := coalesce(v->>'name', '') || '؛ برای دیدن بزنید';
  elsif new.kind = 'receipt' then
    t := 'فیش رسید';
    b := 'سفارش ' || translate(coalesce(v->>'code', ''), '0123456789', '۰۱۲۳۴۵۶۷۸۹') || '، ' || public.push_money((v->>'amount')::numeric) || ' تومان؛ بررسی کنید';
  else return null; end if;
  insert into public.push_outbox (title, body) values (t, b);
  perform net.http_post(url := 'https://kqldulgljqrpwrndiwgc.supabase.co/functions/v1/seenzhin-push', body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 10000);
  return null;
exception when others then return null;   -- a notification problem must never stop an order
end $$;
revoke all on function public.push_on_item(), public.push_money(numeric) from public, anon, authenticated;

drop trigger if exists push_on_item on public.eco_items;
create trigger push_on_item after insert on public.eco_items
  for each row when (new.kind in ('request', 'receipt')) execute function public.push_on_item();
