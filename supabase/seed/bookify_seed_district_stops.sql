-- Bookify nationwide Bangladesh highway stoppages seed (2026-12-19, revised)
-- Safely adds missing intermediate district stops (stop_type = 'BOTH') to ALL approved routes
-- across Bangladesh (Dhaka hub, Cox's Bazar, Chattogram, Sylhet, Rajshahi, Rangpur, Dinajpur,
-- Panchagarh, Bogura, Khulna, Jashore, Benapole, Barishal, Kuakata, Mymensingh, Noakhali,
-- Hill Tracts, and cross-country routes).
-- Safe to run multiple times (never duplicates existing stops, never modifies bookings).

do $$
declare
  perm record;
  o text;
  d text;
  corridor text[];
  v_stop_name text;
  seq int;
  idx int;
  total_stops int;
  v_travel_min int;
begin
  for perm in
    select id, route_id, origin, destination, coalesce(approved_duration_min, proposed_duration_min, 300) as dur_min
    from public.route_permissions
    where status = 'APPROVED'
      and route_id is not null
  loop
    o := lower(trim(perm.origin));
    d := lower(trim(perm.destination));
    corridor := null;

    -- N1: Dhaka ↔ Chattogram ↔ Cox's Bazar ↔ Teknaf
    if o = 'dhaka' and d in ('cox''s bazar', 'coxs bazar', 'cox bazar') then
      corridor := array['Narayanganj', 'Cumilla', 'Feni', 'Chattogram'];
    elsif o in ('cox''s bazar', 'coxs bazar', 'cox bazar') and d = 'dhaka' then
      corridor := array['Chattogram', 'Feni', 'Cumilla', 'Narayanganj'];
    elsif o = 'dhaka' and d = 'teknaf' then
      corridor := array['Narayanganj', 'Cumilla', 'Feni', 'Chattogram', 'Cox''s Bazar'];
    elsif o = 'teknaf' and d = 'dhaka' then
      corridor := array['Cox''s Bazar', 'Chattogram', 'Feni', 'Cumilla', 'Narayanganj'];
    elsif o = 'dhaka' and d in ('chattogram', 'chittagong') then
      corridor := array['Narayanganj', 'Cumilla', 'Feni'];
    elsif o in ('chattogram', 'chittagong') and d = 'dhaka' then
      corridor := array['Feni', 'Cumilla', 'Narayanganj'];
    -- Hill Tracts via Chattogram
    elsif o = 'dhaka' and d in ('bandarban', 'rangamati', 'khagrachhari', 'khagrachari') then
      corridor := array['Narayanganj', 'Cumilla', 'Feni', 'Chattogram'];
    elsif o in ('bandarban', 'rangamati', 'khagrachhari', 'khagrachari') and d = 'dhaka' then
      corridor := array['Chattogram', 'Feni', 'Cumilla', 'Narayanganj'];
    -- Noakhali / Lakshmipur / Chandpur
    elsif o = 'dhaka' and d in ('noakhali', 'maijdee') then
      corridor := array['Narayanganj', 'Cumilla'];
    elsif o in ('noakhali', 'maijdee') and d = 'dhaka' then
      corridor := array['Cumilla', 'Narayanganj'];
    elsif o = 'dhaka' and d in ('lakshmipur', 'laxmipur') then
      corridor := array['Narayanganj', 'Cumilla', 'Noakhali'];
    elsif o in ('lakshmipur', 'laxmipur') and d = 'dhaka' then
      corridor := array['Noakhali', 'Cumilla', 'Narayanganj'];
    -- N2: Dhaka ↔ Sylhet ↔ Sunamganj
    elsif o = 'dhaka' and d = 'sylhet' then
      corridor := array['Narsingdi', 'Brahmanbaria', 'Habiganj', 'Sreemangal', 'Moulvibazar'];
    elsif o = 'sylhet' and d = 'dhaka' then
      corridor := array['Moulvibazar', 'Sreemangal', 'Habiganj', 'Brahmanbaria', 'Narsingdi'];
    elsif o = 'dhaka' and d = 'sunamganj' then
      corridor := array['Narsingdi', 'Brahmanbaria', 'Habiganj', 'Moulvibazar', 'Sylhet'];
    elsif o = 'sunamganj' and d = 'dhaka' then
      corridor := array['Sylhet', 'Moulvibazar', 'Habiganj', 'Brahmanbaria', 'Narsingdi'];
    -- N3: Dhaka ↔ Mymensingh / Jamalpur / Sherpur / Netrokona
    elsif o = 'dhaka' and d = 'mymensingh' then
      corridor := array['Gazipur'];
    elsif o = 'mymensingh' and d = 'dhaka' then
      corridor := array['Gazipur'];
    elsif o = 'dhaka' and d = 'jamalpur' then
      corridor := array['Gazipur', 'Mymensingh'];
    elsif o = 'jamalpur' and d = 'dhaka' then
      corridor := array['Mymensingh', 'Gazipur'];
    elsif o = 'dhaka' and d = 'sherpur' then
      corridor := array['Gazipur', 'Mymensingh', 'Jamalpur'];
    elsif o = 'sherpur' and d = 'dhaka' then
      corridor := array['Jamalpur', 'Mymensingh', 'Gazipur'];
    -- N5 / N6: North Bengal
    elsif o = 'dhaka' and d = 'rajshahi' then
      corridor := array['Savar', 'Gazipur', 'Tangail', 'Sirajganj', 'Natore'];
    elsif o = 'rajshahi' and d = 'dhaka' then
      corridor := array['Natore', 'Sirajganj', 'Tangail', 'Gazipur', 'Savar'];
    elsif o = 'dhaka' and d in ('chapai nawabganj', 'chapainawabganj') then
      corridor := array['Savar', 'Tangail', 'Sirajganj', 'Natore', 'Rajshahi'];
    elsif o in ('chapai nawabganj', 'chapainawabganj') and d = 'dhaka' then
      corridor := array['Rajshahi', 'Natore', 'Sirajganj', 'Tangail', 'Savar'];
    elsif o = 'dhaka' and d in ('bogura', 'bogra') then
      corridor := array['Savar', 'Gazipur', 'Tangail', 'Sirajganj'];
    elsif o in ('bogura', 'bogra') and d = 'dhaka' then
      corridor := array['Sirajganj', 'Tangail', 'Gazipur', 'Savar'];
    elsif o = 'dhaka' and d = 'rangpur' then
      corridor := array['Savar', 'Gazipur', 'Tangail', 'Sirajganj', 'Bogura', 'Gaibandha'];
    elsif o = 'rangpur' and d = 'dhaka' then
      corridor := array['Gaibandha', 'Bogura', 'Sirajganj', 'Tangail', 'Gazipur', 'Savar'];
    elsif o = 'dhaka' and d = 'dinajpur' then
      corridor := array['Tangail', 'Sirajganj', 'Bogura', 'Gaibandha', 'Rangpur', 'Saidpur'];
    elsif o = 'dinajpur' and d = 'dhaka' then
      corridor := array['Saidpur', 'Rangpur', 'Gaibandha', 'Bogura', 'Sirajganj', 'Tangail'];
    elsif o = 'dhaka' and d in ('panchagarh', 'thakurgaon', 'tetulia') then
      corridor := array['Tangail', 'Sirajganj', 'Bogura', 'Rangpur', 'Saidpur', 'Dinajpur'];
    elsif o in ('panchagarh', 'thakurgaon', 'tetulia') and d = 'dhaka' then
      corridor := array['Dinajpur', 'Saidpur', 'Rangpur', 'Bogura', 'Sirajganj', 'Tangail'];
    elsif o = 'dhaka' and d = 'pabna' then
      corridor := array['Savar', 'Tangail', 'Sirajganj'];
    elsif o = 'pabna' and d = 'dhaka' then
      corridor := array['Sirajganj', 'Tangail', 'Savar'];
    -- N8: Padma Bridge / South-West
    elsif o = 'dhaka' and d = 'khulna' then
      corridor := array['Munshiganj', 'Madaripur', 'Faridpur', 'Gopalganj', 'Narail'];
    elsif o = 'khulna' and d = 'dhaka' then
      corridor := array['Narail', 'Gopalganj', 'Faridpur', 'Madaripur', 'Munshiganj'];
    elsif o = 'dhaka' and d in ('satkhira', 'bagerhat') then
      corridor := array['Munshiganj', 'Faridpur', 'Gopalganj', 'Narail', 'Khulna'];
    elsif o in ('satkhira', 'bagerhat') and d = 'dhaka' then
      corridor := array['Khulna', 'Narail', 'Gopalganj', 'Faridpur', 'Munshiganj'];
    elsif o = 'dhaka' and d in ('jessore', 'jashore') then
      corridor := array['Madaripur', 'Faridpur', 'Gopalganj', 'Narail'];
    elsif o in ('jessore', 'jashore') and d = 'dhaka' then
      corridor := array['Narail', 'Gopalganj', 'Faridpur', 'Madaripur'];
    elsif o = 'dhaka' and d = 'benapole' then
      corridor := array['Madaripur', 'Faridpur', 'Gopalganj', 'Narail', 'Jashore'];
    elsif o = 'benapole' and d = 'dhaka' then
      corridor := array['Jashore', 'Narail', 'Gopalganj', 'Faridpur', 'Madaripur'];
    elsif o = 'dhaka' and d in ('barishal', 'barisal') then
      corridor := array['Munshiganj', 'Madaripur', 'Faridpur'];
    elsif o in ('barishal', 'barisal') and d = 'dhaka' then
      corridor := array['Faridpur', 'Madaripur', 'Munshiganj'];
    elsif o = 'dhaka' and d = 'kuakata' then
      corridor := array['Munshiganj', 'Madaripur', 'Barishal', 'Patuakhali'];
    elsif o = 'kuakata' and d = 'dhaka' then
      corridor := array['Patuakhali', 'Barishal', 'Madaripur', 'Munshiganj'];
    end if;

    if corridor is not null then
      select coalesce(max(sequence_order), 0) into seq
      from public.route_stops
      where permission_id = perm.id;

      total_stops := coalesce(array_length(corridor, 1), 0);
      idx := 0;

      foreach v_stop_name in array corridor loop
        idx := idx + 1;
        if not exists (
          select 1 from public.route_stops rs
          where rs.permission_id = perm.id
            and lower(rs.stop_name) = lower(v_stop_name)
        ) then
          seq := seq + 1;
          v_travel_min := greatest(15, round((perm.dur_min::numeric * idx) / (total_stops + 1))::int);
          insert into public.route_stops (route_id, permission_id, stop_name, stop_type, travel_time_min, sequence_order)
          values (perm.route_id, perm.id, v_stop_name, 'BOTH', v_travel_min, seq);
        end if;
      end loop;
    end if;
  end loop;
end
$$;
