-- Bookify smart features (2026-12-18): stop fare proposals, segment fare charging, delay alerts,
-- coupons, analytics. Safe to run more than once. The owner applies this file; nothing runs it for them.

-- 1. Stop fares: km-proportional by default (computed in the app). A vendor may propose the fare from
-- the route start to a stop; it only counts once an admin approves it.
create table if not exists public.stop_fare_proposals (
  id uuid primary key default gen_random_uuid(),
  permission_id uuid not null references public.route_permissions(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id),
  stop_name text not null check (char_length(stop_name) between 2 and 100),
  proposed_fare numeric(10,2) not null check (proposed_fare between 1 and 20000),
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
  admin_note text,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists bk_stop_fare_pending
  on public.stop_fare_proposals (permission_id, lower(stop_name)) where status = 'PENDING';
create index if not exists bk_stop_fare_status on public.stop_fare_proposals (status, created_at desc);

create or replace function public.bk_propose_stop_fare(p_vendor uuid, p_permission uuid, p_stop text, p_fare numeric)
returns public.stop_fare_proposals language plpgsql security definer set search_path = '' as $$
declare
  perm public.route_permissions;
  stop_row public.route_stops;
  row public.stop_fare_proposals;
begin
  select * into perm from public.route_permissions where id = p_permission and vendor_id = p_vendor and status = 'APPROVED';
  if not found then perform public.bk_fail('BK404', 'Approved route not found'); end if;
  select * into stop_row from public.route_stops
    where permission_id = p_permission and lower(stop_name) = lower(trim(p_stop)) and stop_type <> 'BOARDING' limit 1;
  if not found then perform public.bk_fail('BK400', 'Choose a dropping point of this route'); end if;
  if p_fare is null or p_fare < 1 or p_fare > perm.approved_fare then
    perform public.bk_fail('BK400', 'The fare to a stop must be between 1 and the route fare of ' || perm.approved_fare);
  end if;
  if exists (select 1 from public.stop_fare_proposals where permission_id = p_permission
             and lower(stop_name) = lower(stop_row.stop_name) and status = 'PENDING') then
    perform public.bk_fail('BK409', 'A proposal for this stop is already waiting for the admin');
  end if;
  insert into public.stop_fare_proposals (permission_id, vendor_id, stop_name, proposed_fare)
  values (p_permission, p_vendor, stop_row.stop_name, round(p_fare, 2)) returning * into row;
  return row;
end
$$;

create or replace function public.bk_decide_stop_fare(p_admin uuid, p_id uuid, p_approve boolean, p_note text)
returns public.stop_fare_proposals language plpgsql security definer set search_path = '' as $$
declare row public.stop_fare_proposals;
begin
  select * into row from public.stop_fare_proposals where id = p_id for update;
  if not found then perform public.bk_fail('BK404', 'Proposal not found'); end if;
  if row.status <> 'PENDING' then perform public.bk_fail('BK409', 'This proposal has already been decided'); end if;
  if p_approve then
    update public.stop_fare_proposals set status = 'SUPERSEDED'
      where permission_id = row.permission_id and lower(stop_name) = lower(row.stop_name) and status = 'APPROVED';
  end if;
  update public.stop_fare_proposals set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
    admin_note = nullif(trim(p_note), ''), decided_by = p_admin, decided_at = now()
  where id = p_id returning * into row;
  insert into public.audit_logs (actor_id, action, entity, entity_id, details)
  values (p_admin, case when p_approve then 'STOP_FARE_APPROVED' else 'STOP_FARE_REJECTED' end, 'stop_fare_proposal', row.id,
    jsonb_build_object('stop', row.stop_name, 'fare', row.proposed_fare));
  return row;
end
$$;

-- Approved fares from the route start to each stop, for one route permission.
create or replace function public.bk_approved_stop_fares(p_permission uuid)
returns table (stop_name text, fare numeric) language sql stable security definer set search_path = '' as $$
  select s.stop_name, s.proposed_fare from public.stop_fare_proposals s
  where s.permission_id = p_permission and s.status = 'APPROVED'
$$;

-- A hold is created at the full trip fare; the server then prices it for the stretch the passenger rides.
create or replace function public.bk_set_segment_fare(p_user uuid, p_booking uuid, p_unit_fare numeric)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare bk public.bookings; t public.trips;
begin
  select * into bk from public.bookings where id = p_booking and user_id = p_user and status = 'PENDING_PAYMENT' for update;
  if not found then perform public.bk_fail('BK404', 'Booking not found'); end if;
  select * into t from public.trips where id = bk.trip_id;
  if p_unit_fare is null or p_unit_fare <= 0 or p_unit_fare > t.fare then
    perform public.bk_fail('BK400', 'Invalid fare for this trip');
  end if;
  update public.booking_items set price = round(p_unit_fare, 2) where booking_id = bk.id;
  update public.bookings set total_amount = round(p_unit_fare, 2) * bk.seat_count where id = bk.id returning * into bk;
  return bk;
end
$$;

-- Everything above is for the server only.
do $$
declare f record;
begin
  alter table public.stop_fare_proposals enable row level security;
  revoke all on public.stop_fare_proposals from anon, authenticated;
  grant select, insert, update, delete on public.stop_fare_proposals to service_role;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('bk_propose_stop_fare', 'bk_decide_stop_fare', 'bk_approved_stop_fares', 'bk_set_segment_fare') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end
$$;

-- 2. Delay alerts for vendors. When a trip is running 10 or more minutes late, the vendor gets one
-- notification per trip (updated if the delay changes) with idle buses of the same class that
-- could run the trip instead. A trigger on trips keeps this independent of how the delay was set.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  kind text not null check (kind in ('DELAY')),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null,
  body text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  read_at timestamptz,
  resolved_at timestamptz,
  unique (trip_id, kind)
);
create index if not exists bk_notifications_vendor on public.notifications (vendor_id, created_at desc);

-- Idle buses of the same class with no trip overlapping this one.
create or replace function public.bk_replacement_buses(p_trip uuid)
returns table (bus_id uuid, name text, reg_no text, code text)
language sql stable security definer set search_path = '' as $$
  select b.id, coalesce(b.name, b.model_no), b.reg_no, b.code
  from public.trips t
  join public.buses cur on cur.id = t.bus_id
  join public.buses b on b.vendor_id = t.vendor_id and b.bus_type = cur.bus_type and b.status = 'ACTIVE' and b.id <> cur.id
  where t.id = p_trip
    and not exists (select 1 from public.trips x where x.bus_id = b.id and x.status <> 'CANCELLED'
                    and public.bk_trip_dep(x) < public.bk_trip_arr(t) and public.bk_trip_arr(x) > public.bk_trip_dep(t))
  order by b.name
$$;

create or replace function public.bk_trip_delay_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  late int := new.dep_delay_min + new.traffic_delay_min;
  old_late int := case when tg_op = 'UPDATE' then old.dep_delay_min + old.traffic_delay_min else 0 end;
  bus_name text;
  route_name text;
  spare jsonb;
begin
  if late = old_late or new.status in ('CANCELLED', 'COMPLETED') then return new; end if;
  if late < 10 then
    update public.notifications set resolved_at = now(), updated_at = now() where trip_id = new.id and kind = 'DELAY' and resolved_at is null;
    return new;
  end if;
  select coalesce(b.name, b.model_no) || ' (' || b.reg_no || ')' into bus_name from public.buses b where b.id = new.bus_id;
  select r.start_point || ' to ' || r.end_point into route_name from public.routes r where r.id = new.route_id;
  select coalesce(jsonb_agg(jsonb_build_object('bus_id', s.bus_id, 'name', s.name, 'reg_no', s.reg_no, 'code', s.code)), '[]')
    into spare from public.bk_replacement_buses(new.id) s;
  insert into public.notifications (vendor_id, kind, trip_id, title, body, payload)
  values (new.vendor_id, 'DELAY', new.id,
    bus_name || ' is ' || late || ' minutes late',
    route_name || ' trip is running ' || late || ' minutes behind. '
      || case when jsonb_array_length(spare) > 0 then 'You can run a free bus of the same class instead; see the suggestions.' else 'No free bus of the same class is available to replace it.' end,
    jsonb_build_object('delay_min', late, 'cause', new.delay_cause, 'replacements', spare))
  -- A vendor who already read the alert is told again only when it is clearly worse (15 more minutes)
  -- or after it had cleared, so a slowly growing traffic delay does not keep resetting "read".
  on conflict (trip_id, kind) do update set title = excluded.title, body = excluded.body, payload = excluded.payload, updated_at = now(),
    read_at = case when public.notifications.resolved_at is not null
                     or (excluded.payload->>'delay_min')::int >= (public.notifications.payload->>'delay_min')::int + 15
                   then null else public.notifications.read_at end,
    resolved_at = null;
  return new;
end
$$;

drop trigger if exists bk_trip_delay_alert on public.trips;
create trigger bk_trip_delay_alert after update of dep_delay_min, traffic_delay_min on public.trips
  for each row execute function public.bk_trip_delay_alert();

do $$
declare f record;
begin
  alter table public.notifications enable row level security;
  revoke all on public.notifications from anon, authenticated;
  grant select, insert, update, delete on public.notifications to service_role;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('bk_replacement_buses', 'bk_trip_delay_alert') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end
$$;

-- 3. Coupons. The existing coupons table gets limits; a coupon is applied to an unpaid booking,
-- which lowers its total (the payment is created from the total, so the gateway charges the discounted amount).
alter table public.coupons
  add column if not exists description text,
  add column if not exists max_uses int check (max_uses is null or max_uses > 0),
  add column if not exists per_user_limit int not null default 1 check (per_user_limit > 0),
  add column if not exists min_amount numeric(10,2) not null default 0 check (min_amount >= 0),
  add column if not exists max_discount numeric(10,2) check (max_discount is null or max_discount > 0),
  add column if not exists created_at timestamptz not null default now();
do $$ begin
  alter table public.coupons add constraint bk_coupon_value check (discount_value > 0 and (not is_percentage or discount_value <= 100));
exception when duplicate_object then null; end $$;
create unique index if not exists bk_coupon_code_upper on public.coupons (upper(code));

alter table public.bookings
  add column if not exists coupon_id uuid references public.coupons(id),
  add column if not exists discount_amount numeric(10,2) not null default 0 check (discount_amount >= 0);

create or replace function public.bk_apply_coupon(p_user uuid, p_booking uuid, p_code text)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare
  bk public.bookings;
  c public.coupons;
  base numeric;
  disc numeric;
  used int;
  used_by_user int;
begin
  select * into bk from public.bookings where id = p_booking and user_id = p_user and status = 'PENDING_PAYMENT' and expires_at > now() for update;
  if not found then perform public.bk_fail('BK404', 'Booking not found or no longer held'); end if;
  if exists (select 1 from public.payments where booking_id = bk.id) then
    perform public.bk_fail('BK409', 'Payment has already started for this booking, so a coupon can no longer be changed');
  end if;
  select * into c from public.coupons where upper(code) = upper(trim(p_code)) for update;
  if not found or c.status <> 'ACTIVE' or c.expiration_date <= now() then
    perform public.bk_fail('BK400', 'This coupon code is not valid');
  end if;
  base := bk.total_amount + bk.discount_amount;
  if base < c.min_amount then perform public.bk_fail('BK400', 'This coupon needs a booking of at least ' || c.min_amount || ' BDT'); end if;
  select count(*)::int, count(*) filter (where user_id = p_user)::int into used, used_by_user
  from public.bookings where coupon_id = c.id and id <> bk.id and (status = 'CONFIRMED' or (status = 'PENDING_PAYMENT' and expires_at > now()));
  if c.max_uses is not null and used >= c.max_uses then perform public.bk_fail('BK409', 'This coupon has been fully used'); end if;
  if used_by_user >= c.per_user_limit then perform public.bk_fail('BK409', 'You have already used this coupon'); end if;
  disc := case when c.is_percentage then round(base * c.discount_value / 100, 2) else c.discount_value end;
  if c.max_discount is not null then disc := least(disc, c.max_discount); end if;
  disc := least(disc, greatest(base - 1, 0));  -- never free, never negative
  update public.bookings set total_amount = base - disc, discount_amount = disc, coupon_id = c.id where id = bk.id returning * into bk;
  return bk;
end
$$;

create or replace function public.bk_remove_coupon(p_user uuid, p_booking uuid)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare bk public.bookings;
begin
  if exists (select 1 from public.payments where booking_id = p_booking) then
    perform public.bk_fail('BK409', 'Payment has already started for this booking, so a coupon can no longer be changed');
  end if;
  update public.bookings set total_amount = total_amount + discount_amount, discount_amount = 0, coupon_id = null
  where id = p_booking and user_id = p_user and status = 'PENDING_PAYMENT' and expires_at > now() returning * into bk;
  if not found then perform public.bk_fail('BK404', 'Booking not found or no longer held'); end if;
  return bk;
end
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('bk_apply_coupon', 'bk_remove_coupon') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end
$$;

-- 4. Analytics. Revenue is the total of confirmed bookings (after coupons); occupancy is confirmed
-- seats over seats on offer. p_vendor null means every operator (admin).
create or replace function public.bk_analytics(p_vendor uuid, p_from date, p_to date)
returns table (route_id uuid, route_name text, day date, trips int, seats_sold int, seats_total int, revenue numeric, refunds numeric)
language sql stable security definer set search_path = '' as $$
  select r.id, r.start_point || ' to ' || r.end_point, (t.departure_at at time zone 'Asia/Dhaka')::date,
    count(*)::int,
    coalesce(sum(s.sold), 0)::int,
    sum(cardinality(public.bk_layout_seats(c.seat_layout_json)))::int,
    coalesce(sum(s.revenue), 0),
    coalesce(sum(s.refunds), 0)
  from public.trips t
  join public.routes r on r.id = t.route_id
  join public.buses b on b.id = t.bus_id
  join public.bus_capacities c on c.id = b.capacity_id
  left join lateral (
    select (select count(*) from public.booking_items bi where bi.trip_id = t.id and bi.status = 'CONFIRMED') as sold,
      (select sum(bk.total_amount) from public.bookings bk where bk.trip_id = t.id and bk.status = 'CONFIRMED') as revenue,
      (select sum(bk.refund_amount) from public.bookings bk where bk.trip_id = t.id and bk.refund_status <> 'NONE') as refunds
  ) s on true
  where (p_vendor is null or t.vendor_id = p_vendor) and t.status <> 'CANCELLED'
    and (t.departure_at at time zone 'Asia/Dhaka')::date between p_from and p_to
  group by r.id, r.start_point, r.end_point, (t.departure_at at time zone 'Asia/Dhaka')::date
  order by 3, 2
$$;

-- Typical occupancy by weekday (0 = Sunday) for one route over the last 8 weeks. Recent weeks count
-- more: this week's weight is 8, eight weeks ago it is 1. Only trips that already left are counted.
create or replace function public.bk_demand_by_weekday(p_vendor uuid, p_route uuid)
returns table (dow int, trips int, occupancy numeric)
language sql stable security definer set search_path = '' as $$
  with x as (
    select extract(dow from t.departure_at at time zone 'Asia/Dhaka')::int as dow,
      greatest(1, 8 - floor(extract(epoch from now() - t.departure_at) / 604800)::int) as w,
      (select count(*) from public.booking_items bi where bi.trip_id = t.id and bi.status = 'CONFIRMED')::numeric
        / nullif(cardinality(public.bk_layout_seats(c.seat_layout_json)), 0) as occ
    from public.trips t
    join public.buses b on b.id = t.bus_id
    join public.bus_capacities c on c.id = b.capacity_id
    where t.route_id = p_route and (p_vendor is null or t.vendor_id = p_vendor) and t.status <> 'CANCELLED'
      and t.departure_at < now() and t.departure_at >= now() - interval '56 days'
  )
  select dow, count(*)::int, round(sum(occ * w) / sum(w), 4) from x where occ is not null group by dow order by dow
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('bk_analytics', 'bk_demand_by_weekday') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end
$$;
