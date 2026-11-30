-- Decision 38: a custom order's progress for the customer, by its tracking code (from the link Servin sends).
-- Run once in the Supabase SQL Editor of project kqldulgljqrpwrndiwgc. Adds one read-only function; no table changes.
-- Only the stage, the stage dates, the expected date and the piece's name come out: never a price, a name or a phone.
-- The code is long and random (16 characters, ~80 bits), so it cannot be guessed; a wrong code answers nothing.
begin;

create or replace function public.seenzhin_track(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_token ~ '^t[a-z0-9]{12,40}$' then (
    select jsonb_build_object(
      'title', coalesce(nullif(btrim(o.v->'spec'->>'title'), ''), nullif(btrim(o.v->'spec'->>'sub'), ''), 'سفارش اختصاصی'),
      'stage', o.v->>'stage',
      'due', o.v->'due',
      'at', jsonb_build_object('request', o.v->'createdAt', 'deposit', o.v->'depositAt', 'making', o.v->'makingAt',
        'ready', o.v->'readyAt', 'done', o.v->'doneAt', 'cancelled', o.v->'cancelledAt'))
    from (select e.data->'value' v from public.eco_items e
          where e.app = 'seenzhin' and e.space_id = '9d311a45-25c3-4c2d-8774-5e21deeba75c'::uuid and e.kind = 'order'
            and coalesce(e.data->>'deleted', 'false') <> 'true' and e.data->'value'->>'track' = p_token
          limit 1) o)
  end;
$$;
revoke all on function public.seenzhin_track(text) from public;
grant execute on function public.seenzhin_track(text) to anon, authenticated;

commit;
