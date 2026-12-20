-- Bookify schedule rules (2026-12-19)
--  1. A schedule may repeat with no end date ("Never"): valid_until stays null and trips are
--     rolled forward on a 60 day horizon until the vendor stops the schedule.
--  2. One vendor cannot publish two departures on the same route less than 30 minutes apart.
-- Apply this file in the Supabase SQL editor. It only adds a column, new helpers and new function bodies.

alter table public.trip_schedules add column if not exists generated_through date;

-- Minimum gap, in minutes, between two departures of one vendor on the same route.
create or replace function public.bk_min_departure_gap_min() returns int
language sql stable set search_path = '' as $$
  select case when current_setting('bookify.seed_mode', true) = 'on' then 0 else 30 end $$;

-- Another trip of this vendor on this route that leaves within the minimum gap of p_start, if any.
create or replace function public.bk_vendor_gap_conflict(p_vendor uuid, p_route uuid, p_start timestamptz)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select x.departure_at from public.trips x
  where x.vendor_id = p_vendor and x.route_id = p_route and x.status <> 'CANCELLED'
    and abs(extract(epoch from (x.departure_at - p_start))) < public.bk_min_departure_gap_min() * 60
  order by x.departure_at limit 1
$$;

-- Generate dated trips for one schedule. Strict (publishing) fails on a clash; lenient (rolling
-- forward a never-ending schedule) skips the clashing day. Returns the number of trips created.
create or replace function public.bk_materialize_schedule(p_sched uuid, p_from date, p_until date, p_strict boolean)
returns int language plpgsql security definer set search_path = '' as $$
declare
  s public.trip_schedules;
  b public.buses;
  perm public.route_permissions;
  d date;
  starts timestamptz;
  finish timestamptz;
  clash timestamptz;
  created int := 0;
begin
  select * into s from public.trip_schedules where id = p_sched;
  select * into b from public.buses where id = s.bus_id;
  select * into perm from public.route_permissions where id = s.permission_id;
  d := p_from;
  while d <= p_until loop
    if extract(dow from d)::smallint = any(s.days_of_week) then
      starts := (d + s.departure_time) at time zone 'Asia/Dhaka';
      finish := starts + make_interval(mins => perm.approved_duration_min);
      if starts > public.bk_now() + interval '1 hour' then
        if exists (select 1 from public.trips x where x.bus_id = b.id and x.status <> 'CANCELLED'
                   and public.bk_trip_dep(x) < finish and public.bk_trip_arr(x) > starts) then
          if p_strict then
            perform public.bk_fail('BK409', 'Bus ' || b.code || ' is still on another trip around '
              || to_char(starts at time zone 'Asia/Dhaka', 'DD Mon YYYY HH24:MI'));
          end if;
          d := d + 1;
          continue;
        end if;
        clash := public.bk_vendor_gap_conflict(s.vendor_id, perm.route_id, starts);
        if clash is not null then
          if p_strict then
            perform public.bk_fail('BK409', 'You already have a departure on this route at '
              || to_char(clash at time zone 'Asia/Dhaka', 'DD Mon YYYY HH24:MI')
              || '. Keep at least ' || public.bk_min_departure_gap_min() || ' minutes between two departures of the same operator.');
          end if;
          d := d + 1;
          continue;
        end if;
        insert into public.trips (bus_id, route_id, schedule_id, date, status, vendor_id, permission_id, departure_at, arrival_at, fare)
        values (b.id, perm.route_id, s.id, d, 'SCHEDULED', s.vendor_id, perm.id, starts, finish, s.base_price);
        created := created + 1;
      end if;
    end if;
    d := d + 1;
  end loop;
  return created;
end
$$;

-- p_until null = "Never": repeat on the chosen weekdays until the vendor stops the schedule.
create or replace function public.bk_create_schedule(p_vendor uuid, p_bus uuid, p_permission uuid,
  p_departure time, p_days smallint[], p_from date, p_until date, p_fare numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.vendors;
  b public.buses;
  perm public.route_permissions;
  sched public.trip_schedules;
  today date := (now() at time zone 'Asia/Dhaka')::date;
  horizon date;
  created int;
begin
  select * into v from public.vendors where id = p_vendor;
  if not found or v.status <> 'ACTIVE' then
    perform public.bk_fail('BK403', 'Your operator account is suspended');
  end if;
  select * into b from public.buses where id = p_bus and vendor_id = p_vendor for update;
  if not found or b.status <> 'ACTIVE' then perform public.bk_fail('BK400', 'Choose one of your available buses'); end if;
  select * into perm from public.route_permissions where id = p_permission and vendor_id = p_vendor;
  if not found or perm.status <> 'APPROVED' then
    perform public.bk_fail('BK403', 'This route has not been approved for you');
  end if;
  if perm.bus_type <> b.bus_type then
    perform public.bk_fail('BK400', 'The bus class does not match the approved route class');
  end if;
  if p_fare is null or p_fare < 50 or p_fare > perm.approved_fare then
    perform public.bk_fail('BK400', 'Fare must be between 50 and the approved ' || perm.approved_fare || ' BDT');
  end if;
  if p_from is null or p_from < today or (p_until is not null and (p_until < p_from or p_until > p_from + 90)) then
    perform public.bk_fail('BK400', 'Choose a start date of today or later, and an end date at most 90 days later (or Never)');
  end if;
  if p_days is null or cardinality(p_days) = 0 or not p_days <@ array[0,1,2,3,4,5,6]::smallint[] then
    perform public.bk_fail('BK400', 'Choose at least one day of the week');
  end if;

  horizon := coalesce(p_until, greatest(p_from, today) + 60);
  insert into public.trip_schedules (departure_time, arrival_time, base_price, currency, vendor_id, route_id, bus_id,
    permission_id, days_of_week, valid_from, valid_until, active, generated_through)
  values (p_departure, p_departure + make_interval(mins => perm.approved_duration_min), p_fare, 'BDT', p_vendor, perm.route_id, b.id,
    perm.id, p_days, p_from, p_until, true, horizon)
  returning * into sched;

  created := public.bk_materialize_schedule(sched.id, p_from, horizon, true);
  if created = 0 then perform public.bk_fail('BK400', 'No departures fall inside this date range'); end if;
  return jsonb_build_object('schedule_id', sched.id, 'trips_created', created, 'repeats_forever', p_until is null);
end
$$;

-- Roll never-ending schedules forward so they always have 60 days of trips on sale.
create or replace function public.bk_extend_open_schedules() returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_real_now timestamptz := now();
  v_sim_now timestamptz := now();
  v_clock record;
  today date;
  total int := 0;
begin
  select speed, real_anchor, sim_anchor into v_clock from public.sim_clock limit 1;
  if found and v_clock.speed > 1 and v_clock.real_anchor is not null and v_clock.sim_anchor is not null then
    v_sim_now := v_clock.sim_anchor + (v_real_now - v_clock.real_anchor) * v_clock.speed;
  end if;
  today := greatest(
    (v_real_now at time zone 'Asia/Dhaka')::date,
    (v_sim_now at time zone 'Asia/Dhaka')::date
  );
  for r in select id, generated_through from public.trip_schedules
           where active and valid_until is null and (generated_through is null or generated_through < today + 60) loop
    total := total + public.bk_materialize_schedule(r.id, greatest(coalesce(r.generated_through + 1, today), today), today + 60, false);
    update public.trip_schedules set generated_through = today + 60 where id = r.id;
  end loop;
  return total;
end
$$;

-- Vendor stops a repeating schedule: no more trips are generated; future unsold trips are removed.
create or replace function public.bk_stop_schedule(p_vendor uuid, p_schedule uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  removed int;
begin
  update public.trip_schedules set active = false where id = p_schedule and vendor_id = p_vendor;
  if not found then perform public.bk_fail('BK404', 'Schedule not found'); end if;
  delete from public.trips t where t.schedule_id = p_schedule and t.status = 'SCHEDULED'
    and t.departure_at > public.bk_now()
    and not exists (select 1 from public.bookings bk where bk.trip_id = t.id);
  get diagnostics removed = row_count;
  return removed;
end
$$;

do $$
declare f text;
begin
  foreach f in array array['public.bk_min_departure_gap_min()', 'public.bk_vendor_gap_conflict(uuid, uuid, timestamptz)',
    'public.bk_materialize_schedule(uuid, date, date, boolean)', 'public.bk_extend_open_schedules()', 'public.bk_stop_schedule(uuid, uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
