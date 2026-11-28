-- Bookify hardening: a Postgres rate limiter, payment reconciliation and housekeeping.
-- Free-tier friendly (no extra services, tiny tables). Safe to re-run. Apply after
-- 20261124120000_bookify_v2_production.sql and 20261125120000_bookify_live_map.sql.

-- 1. Rate limiter (fixed window counters) --------------------------------------------
create table if not exists public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant all on public.rate_limits to service_role;

-- Count one hit for the bucket. Returns true while the caller is within p_limit hits per window.
create or replace function public.bk_rate_hit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  w timestamptz;
  n integer;
begin
  if p_limit < 1 or p_window_seconds < 1 then
    raise exception 'invalid rate limit' using errcode = 'BK400';
  end if;
  w := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as r (bucket, window_start, hits)
  values (left(p_bucket, 200), w, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning r.hits into n;
  return n <= p_limit;
end
$$;

-- Counters older than a day are useless; keep the table tiny.
create or replace function public.bk_prune_rate_limits()
returns int language sql security definer set search_path = '' as $$
  with gone as (delete from public.rate_limits where window_start < now() - interval '1 day' returning 1)
  select count(*)::int from gone
$$;

-- 2. Payment reconciliation ----------------------------------------------------------
-- Payments that were started a while ago and never reported back (lost IPN or webhook).
-- The server asks the gateway about each one and confirms or fails it.
create or replace function public.bk_stale_payments(p_min_age_minutes integer default 5, p_limit integer default 25)
returns table (reference text, method text, booking_id uuid, amount numeric)
language sql stable security definer set search_path = '' as $$
  select p.gateway_session_id, p.payment_method::text, p.booking_id, p.amount
  from public.payments p
  where p.status = 'INITIATED' and p.gateway_session_id is not null
    and p.updated_at < now() - make_interval(mins => greatest(p_min_age_minutes, 1))
    and p.updated_at > now() - interval '2 days'
  order by p.updated_at
  limit least(greatest(p_limit, 1), 100)
$$;

-- 3. Housekeeping --------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname in ('bookify-prune-rate-limits', 'bookify-prune-positions');
  perform cron.schedule('bookify-prune-rate-limits', '17 * * * *', 'select public.bk_prune_rate_limits()');
  perform cron.schedule('bookify-prune-positions', '23 3 * * *', 'select public.bk_prune_positions()');
exception when others then
  raise notice 'pg_cron not enabled (%): pruning also runs from /api/cron/sync-trips', sqlerrm;
end
$$;

create index if not exists bk_payments_stale on public.payments (updated_at) where status = 'INITIATED';

-- 4. Function permissions: server only -----------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('bk_rate_hit', 'bk_prune_rate_limits', 'bk_stale_payments') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end
$$;
