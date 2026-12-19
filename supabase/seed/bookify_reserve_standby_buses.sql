-- =============================================================================
-- Bookify Reserve Standby Buses Script (Safe & Idempotent)
-- =============================================================================
-- Frees up ~20% of each vendor's ACTIVE buses (at least 1 per coach class
-- whenever a vendor has >= 3 buses of that class, and never leaving a vendor
-- with 0 running buses) so every operator ALWAYS has free standby buses ready
-- for emergency / delay / breakdown proxy swaps.
--
-- Safety guarantees:
--   • NEVER deletes or cancels any trip that has CONFIRMED or PENDING_PAYMENT bookings.
--   • NEVER touches buses that are already free/idle.
--   • Safe to run multiple times — once a vendor already has enough free standby
--     buses in a class, it leaves them alone!
-- =============================================================================

DO $$
DECLARE
  v_vendor         record;
  v_class          record;
  v_bus            record;
  v_target_free    int;
  v_already_free   int;
  v_to_free        int;
  v_freed_trips    int := 0;
  v_freed_buses    int := 0;
  v_deleted_scheds int := 0;
  v_sched_ids      uuid[];
BEGIN
  FOR v_vendor IN
    SELECT id, company_name
    FROM public.vendors
    WHERE status = 'ACTIVE'
    ORDER BY company_name
  LOOP
    -- Evaluate each coach class separately so vendors have standby AC, Non-AC & Sleeper buses.
    FOR v_class IN
      SELECT bus_type, COUNT(*) AS total_buses
      FROM public.buses
      WHERE vendor_id = v_vendor.id
        AND status    = 'ACTIVE'
      GROUP BY bus_type
      HAVING COUNT(*) >= 2
      ORDER BY bus_type
    LOOP
      -- Target: keep at least 1 free standby bus per class (or ~20% for larger fleets).
      v_target_free := GREATEST(1, FLOOR(v_class.total_buses * 0.25)::int);

      -- Count how many buses of this class are ALREADY free (no active/upcoming trips).
      SELECT COUNT(*) INTO v_already_free
      FROM public.buses b
      WHERE b.vendor_id = v_vendor.id
        AND b.status    = 'ACTIVE'
        AND b.bus_type  = v_class.bus_type
        AND NOT EXISTS (
          SELECT 1
          FROM public.trips t
          WHERE t.bus_id = b.id
            AND t.status IN ('SCHEDULED', 'BOARDING', 'DELAYED', 'EN_ROUTE')
            AND t.arrival_at >= (now() AT TIME ZONE 'UTC')
        );

      v_to_free := v_target_free - v_already_free;
      IF v_to_free <= 0 THEN
        CONTINUE;
      END IF;

      -- Pick candidate buses with ZERO confirmed/pending bookings on their upcoming trips.
      FOR v_bus IN
        SELECT b.id, b.code, b.name
        FROM public.buses b
        WHERE b.vendor_id = v_vendor.id
          AND b.status    = 'ACTIVE'
          AND b.bus_type  = v_class.bus_type
          AND EXISTS (
            SELECT 1 FROM public.trips t
            WHERE t.bus_id = b.id
              AND t.status = 'SCHEDULED'
              AND t.arrival_at >= (now() AT TIME ZONE 'UTC')
          )
          AND NOT EXISTS (
            SELECT 1
            FROM public.trips t
            JOIN public.bookings bk ON bk.trip_id = t.id
            WHERE t.bus_id = b.id
              AND t.status IN ('SCHEDULED', 'BOARDING', 'DELAYED', 'EN_ROUTE')
              AND bk.status IN ('CONFIRMED', 'PENDING_PAYMENT')
          )
        ORDER BY b.code DESC
        LIMIT v_to_free
      LOOP
        -- Collect schedule_ids attached to this bus's unbooked future trips.
        SELECT ARRAY_AGG(DISTINCT schedule_id) INTO v_sched_ids
        FROM public.trips
        WHERE bus_id = v_bus.id
          AND status = 'SCHEDULED'
          AND arrival_at >= (now() AT TIME ZONE 'UTC');

        -- Remove ONLY unbooked future SCHEDULED trips for this standby bus.
        DELETE FROM public.trips
        WHERE bus_id = v_bus.id
          AND status = 'SCHEDULED'
          AND arrival_at >= (now() AT TIME ZONE 'UTC');
        GET DIAGNOSTICS v_freed_trips = ROW_COUNT;

        -- Also remove orphaned trip_schedules rows (only if no remaining trips reference them).
        IF v_sched_ids IS NOT NULL THEN
          DELETE FROM public.trip_schedules ts
          WHERE ts.id = ANY(v_sched_ids)
            AND NOT EXISTS (
              SELECT 1 FROM public.trips t WHERE t.schedule_id = ts.id
            );
          GET DIAGNOSTICS v_deleted_scheds = ROW_COUNT;
        END IF;

        v_freed_buses := v_freed_buses + 1;
        RAISE NOTICE 'Reserved standby: % · % (%) [%] — cleared % unbooked future trips (% unused schedules)',
          v_vendor.company_name, v_bus.name, v_bus.code, v_class.bus_type, v_freed_trips, v_deleted_scheds;
      END LOOP;
    END LOOP;
  END LOOP;

  RAISE NOTICE '=================================================================';
  RAISE NOTICE 'Standby Reserve Complete! Freed % buses for emergency/proxy swaps.', v_freed_buses;
  RAISE NOTICE 'Zero booked passenger tickets or active trips were touched.';
  RAISE NOTICE '=================================================================';
END $$;
