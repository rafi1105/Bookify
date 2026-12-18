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
