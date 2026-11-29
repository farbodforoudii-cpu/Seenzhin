-- Shop accounts (SHOP-PLAN.md stage 2, decision 32). Customers sign up on the site with phone + password; email is
-- optional (reset by email once an email service exists; until then Servin resets from the app).
-- Tables are closed; everything goes through these functions. Passwords: bcrypt (pgcrypto). Sessions: a random
-- token kept only on the customer's device; the server stores its SHA-256.
create extension if not exists pgcrypto with schema extensions;

create table public.shop_customers (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  pass_hash text not null,
  name text not null,
  birth text,                       -- Jalali date as entered, «YYYY/MM/DD»
  email text,
  fails int not null default 0,     -- wrong passwords in a row
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.shop_sessions (
  token_hash text primary key,
  customer_id uuid not null references public.shop_customers(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '180 days'
);
create index shop_sessions_customer on public.shop_sessions (customer_id);
alter table public.shop_customers enable row level security;
alter table public.shop_sessions enable row level security;
revoke all on public.shop_customers, public.shop_sessions from anon, authenticated;

-- Iranian mobile → 09xxxxxxxxx; other countries → +digits. Null when not a phone number.
create or replace function public.shop_phone(p text) returns text
language sql immutable set search_path = '' as $$
  select case
    when x ~ '^(\+98|0098|98)?0?9[0-9]{9}$' then '0' || right(x, 10)
    when x ~ '^(\+|00)[1-9][0-9]{7,14}$' then '+' || regexp_replace(x, '^(\+|00)', '')
    else null end
  from (select translate(regexp_replace(coalesce(p, ''), '[\s\-()]', '', 'g'), '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789') x) t;
$$;

create or replace function public.shop_profile(c public.shop_customers) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'phone', c.phone, 'name', c.name, 'birth', c.birth, 'email', c.email, 'since', c.created_at);
$$;

-- The customer of a session token, or an error.
create or replace function public.shop_who(p_token text) returns public.shop_customers
language plpgsql stable security definer set search_path = '' as $$
declare c public.shop_customers;
begin
  select cu.* into c from public.shop_sessions s join public.shop_customers cu on cu.id = s.customer_id
    where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and s.expires_at > now();
  if c.id is null then raise exception 'signed out'; end if;
  return c;
end $$;

create or replace function public.shop_new_session(p_customer uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into public.shop_sessions (token_hash, customer_id) values (encode(extensions.digest(t, 'sha256'), 'hex'), p_customer);
  delete from public.shop_sessions where customer_id = p_customer and expires_at < now();
  return t;
end $$;

-- Checks shared by sign-up and profile edits. Raises a short English code the site turns into Persian.
create or replace function public.shop_check(p_name text, p_birth text, p_email text) returns void
language plpgsql set search_path = '' as $$
begin
  if length(btrim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'bad name'; end if;
  if coalesce(p_birth, '') <> '' and p_birth !~ '^1[34][0-9]{2}/(0[1-9]|1[0-2])/(0[1-9]|[12][0-9]|3[01])$' then raise exception 'bad birth'; end if;
  if coalesce(p_email, '') <> '' and (length(p_email) > 120 or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$') then raise exception 'bad email'; end if;
end $$;

create or replace function public.shop_signup(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := public.shop_phone(p->>'phone'); pw text := coalesce(p->>'password', ''); n int; c public.shop_customers;
  em text := nullif(lower(btrim(coalesce(p->>'email', ''))), ''); bi text := nullif(btrim(coalesce(p->>'birth', '')), '');
begin
  if ph is null then raise exception 'bad phone'; end if;
  if length(pw) < 8 or length(pw) > 100 then raise exception 'short password'; end if;
  perform public.shop_check(p->>'name', bi, em);
  select count(*) into n from public.shop_customers where created_at > now() - interval '1 hour';
  if n >= 30 then raise exception 'busy, try later'; end if;
  if exists (select 1 from public.shop_customers where phone = ph) then raise exception 'phone taken'; end if;
  insert into public.shop_customers (phone, pass_hash, name, birth, email)
    values (ph, extensions.crypt(pw, extensions.gen_salt('bf', 10)), btrim(p->>'name'), bi, em) returning * into c;
  return jsonb_build_object('token', public.shop_new_session(c.id), 'me', public.shop_profile(c));
end $$;

-- Five wrong passwords in a row lock the account for 15 minutes. A wrong password answers {error} instead of
-- raising, so the count is kept (an exception would roll it back).
create or replace function public.shop_login(p_phone text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.shop_customers;
begin
  select * into c from public.shop_customers where phone = public.shop_phone(p_phone);
  if c.id is null then perform extensions.crypt('x', extensions.gen_salt('bf', 10)); return jsonb_build_object('error', 'wrong phone or password'); end if;
  if c.locked_until > now() then return jsonb_build_object('error', 'locked'); end if;
  if c.pass_hash <> extensions.crypt(coalesce(p_password, ''), c.pass_hash) then
    update public.shop_customers set fails = fails + 1,
      locked_until = case when fails + 1 >= 5 then now() + interval '15 minutes' end where id = c.id;
    return jsonb_build_object('error', 'wrong phone or password');
  end if;
  update public.shop_customers set fails = 0, locked_until = null where id = c.id;
  return jsonb_build_object('token', public.shop_new_session(c.id), 'me', public.shop_profile(c));
end $$;

create or replace function public.shop_me(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$ select public.shop_profile(public.shop_who(p_token)); $$;

create or replace function public.shop_update(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.shop_customers := public.shop_who(p_token);
  em text := nullif(lower(btrim(coalesce(p->>'email', ''))), ''); bi text := nullif(btrim(coalesce(p->>'birth', '')), '');
begin
  perform public.shop_check(p->>'name', bi, em);
  update public.shop_customers set name = btrim(p->>'name'), birth = bi, email = em, updated_at = now() where id = c.id returning * into c;
  return public.shop_profile(c);
end $$;

create or replace function public.shop_password(p_token text, p_old text, p_new text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c public.shop_customers := public.shop_who(p_token);
begin
  if c.pass_hash <> extensions.crypt(coalesce(p_old, ''), c.pass_hash) then raise exception 'wrong password'; end if;
  if length(coalesce(p_new, '')) < 8 or length(p_new) > 100 then raise exception 'short password'; end if;
  update public.shop_customers set pass_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now() where id = c.id;
  delete from public.shop_sessions where customer_id = c.id and token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex');
  return true;
end $$;

create or replace function public.shop_logout(p_token text) returns boolean
language sql security definer set search_path = '' as $$
  delete from public.shop_sessions where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') returning true;
$$;

-- For the app (Servin): only with the account's sync key. List customers; set a temporary password for one.
create or replace function public.shop_admin_customers(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.eco_space(p_key) is distinct from '9d311a45-25c3-4c2d-8774-5e21deeba75c'::uuid then raise exception 'unknown sync key'; end if;
  return coalesce((select jsonb_agg(public.shop_profile(c) order by c.created_at desc) from public.shop_customers c), '[]'::jsonb);
end $$;

create or replace function public.shop_admin_reset(p_key text, p_customer uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare t text := lpad((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 100000000)::text, 8, '0');
begin
  if public.eco_space(p_key) is distinct from '9d311a45-25c3-4c2d-8774-5e21deeba75c'::uuid then raise exception 'unknown sync key'; end if;
  update public.shop_customers set pass_hash = extensions.crypt(t, extensions.gen_salt('bf', 10)), fails = 0, locked_until = null, updated_at = now()
    where id = p_customer;
  if not found then raise exception 'no such customer'; end if;
  delete from public.shop_sessions where customer_id = p_customer;
  return t;
end $$;

-- Only the public entry points are callable from outside.
revoke all on function public.shop_phone(text), public.shop_profile(public.shop_customers), public.shop_who(text),
  public.shop_new_session(uuid), public.shop_check(text, text, text) from public, anon, authenticated;
revoke all on function public.shop_signup(jsonb), public.shop_login(text, text), public.shop_me(text), public.shop_update(text, jsonb),
  public.shop_password(text, text, text), public.shop_logout(text), public.shop_admin_customers(text), public.shop_admin_reset(text, uuid) from public;
grant execute on function public.shop_signup(jsonb), public.shop_login(text, text), public.shop_me(text), public.shop_update(text, jsonb),
  public.shop_password(text, text, text), public.shop_logout(text), public.shop_admin_customers(text), public.shop_admin_reset(text, uuid) to anon, authenticated;
