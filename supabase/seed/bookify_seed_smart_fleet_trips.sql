-- =============================================================================
-- Bookify Smart Fleet Trip Activation Seed (100% Idempotent & Non-Destructive)
-- =============================================================================
-- What this script does:
--   1. Scans ALL ACTIVE vendors and ALL ACTIVE buses automatically.
--   2. COMPLETELY SKIPS any bus that already has an upcoming/running trip
--      (so every bus you scheduled manually is 100% UNTOUCHED).
--   3. Assigns every remaining idle bus to an APPROVED route matching its
--      bus_type (AC / NON_AC / SLEEPER), rotating evenly across all routes
--      and spreading departures across the full 24-hour clock so buses are
--      ALWAYS running on the Live Map.
--   4. Uses `p_until = NULL` ("Keep running / Never ends") if the repeating
--      schedule migration (20261219120000_bookify_schedule_rules.sql) is
--      applied; otherwise gracefully falls back to a 60-day rolling schedule.
--   5. Prints a summary NOTICE with activated vs. skipped buses.
--
-- Safe to run multiple times in Supabase SQL Editor!
-- =============================================================================

DO $$
DECLARE
  v_today          date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  v_times          time[] := ARRAY[
                     '06:00'::time, '08:30'::time, '11:00'::time, '13:30'::time,
                     '16:00'::time, '18:30'::time, '21:00'::time, '23:30'::time
                   ];
  v_all_days       smallint[] := ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[];
  v_has_never      boolean := false;

  v_vendor         record;
  v_bus            record;
  v_perm           record;
  v_perm_count     int;
  v_perm_offset    int;
  v_slot_idx       int := 0;
  v_dep_time       time;
  v_until          date;
  v_res            jsonb;

  v_skipped_busy   int := 0;
  v_skipped_noperm int := 0;
  v_activated      int := 0;
  v_trips_total    int := 0;
BEGIN
  -- Detect whether the "Keep running (Never ends)" migration is applied.
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'trip_schedules'
      AND column_name  = 'generated_through'
  ) INTO v_has_never;

  v_until := CASE WHEN v_has_never THEN NULL ELSE v_today + 60 END;

  FOR v_vendor IN
    SELECT id, company_name
    FROM public.vendors
    WHERE status = 'ACTIVE'
    ORDER BY company_name
  LOOP
    v_slot_idx := 0;

    FOR v_bus IN
      SELECT id, code, name, bus_type
      FROM public.buses
      WHERE vendor_id = v_vendor.id
        AND status    = 'ACTIVE'
      ORDER BY bus_type, code
    LOOP
      -- Skip any bus that already has a live/upcoming trip (protects custom schedules!).
      IF EXISTS (
        SELECT 1
        FROM public.trips t
        WHERE t.bus_id = v_bus.id
          AND t.status IN ('SCHEDULED', 'BOARDING', 'DELAYED', 'EN_ROUTE')
          AND t.arrival_at >= (now() AT TIME ZONE 'UTC')
      ) THEN
        v_skipped_busy := v_skipped_busy + 1;
        CONTINUE;
      END IF;

      -- Count approved routes matching this bus's class for this vendor.
      SELECT COUNT(*) INTO v_perm_count
      FROM public.route_permissions rp
      WHERE rp.vendor_id = v_vendor.id
        AND rp.status    = 'APPROVED'
        AND rp.bus_type  = v_bus.bus_type;

      IF v_perm_count = 0 THEN
        v_skipped_noperm := v_skipped_noperm + 1;
        CONTINUE;
      END IF;

      -- Rotate evenly across matching approved routes (balances 2-way corridors).
      v_perm_offset := v_slot_idx % v_perm_count;
      SELECT rp.* INTO v_perm
      FROM public.route_permissions rp
      WHERE rp.vendor_id = v_vendor.id
        AND rp.status    = 'APPROVED'
        AND rp.bus_type  = v_bus.bus_type
      ORDER BY rp.origin, rp.destination
      OFFSET v_perm_offset
      LIMIT 1;

      -- Spread departure times evenly across 24 hours.
      v_dep_time := v_times[(v_slot_idx % array_length(v_times, 1)) + 1];
      v_slot_idx := v_slot_idx + 1;

      BEGIN
        SELECT public.bk_create_schedule(
          v_vendor.id,
          v_bus.id,
          v_perm.id,
          v_dep_time,
          v_all_days,
          v_today,
          v_until,
          v_perm.approved_fare
        ) INTO v_res;

        v_activated   := v_activated + 1;
        v_trips_total := v_trips_total + COALESCE((v_res->>'trips_created')::int, 0);

        RAISE NOTICE 'Activated % (%) on % -> % at % (fare % BDT, created % trips)',
          v_bus.name, v_bus.code, v_perm.origin, v_perm.destination,
          v_dep_time, v_perm.approved_fare, COALESCE((v_res->>'trips_created')::int, 0);
      EXCEPTION WHEN OTHERS THEN
        -- If any edge-case constraint fails for one bus (e.g. partial overlap), log & continue safely.
        RAISE NOTICE 'Skipped % (%) due to: %', v_bus.name, v_bus.code, SQLERRM;
      END;
    END LOOP;
  END LOOP;

  RAISE NOTICE '=================================================================';
  RAISE NOTICE 'Bookify Smart Fleet Seed Complete!';
  RAISE NOTICE '  Mode              : %', CASE WHEN v_has_never THEN 'Keep running (Never ends)' ELSE '60-day continuous rolling' END;
  RAISE NOTICE '  Buses activated   : %', v_activated;
  RAISE NOTICE '  Trips created     : %', v_trips_total;
  RAISE NOTICE '  Skipped (custom)  : % (already had active/upcoming trips)', v_skipped_busy;
  RAISE NOTICE '  Skipped (no route): % (no approved route for that bus class)', v_skipped_noperm;
  RAISE NOTICE '=================================================================';
END $$;
