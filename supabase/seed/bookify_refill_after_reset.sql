-- =============================================================================
-- Bookify Refill After Clock Reset (Safe & Idempotent)
-- =============================================================================
-- Fixes the gap created when you click "Reset to today" (Dec 20, 2026) after
-- the 60x simulation clock had already pushed trips out to Feb 2027.
--
-- What it does:
--   1. Deletes ONLY UNBOOKED future trips sitting past today with no bookings
--      (so any passenger booking stays 100% untouched!).
--   2. Resets any mistakenly future "EN_ROUTE" booked trips back to 'SCHEDULED'.
--   3. Resets `generated_through = NULL` on all active repeating schedules
--      and immediately calls `bk_extend_open_schedules()` so fresh trips start
--      from TODAY (Asia/Dhaka) for the next 60 days!
-- =============================================================================

DO $$
DECLARE
  v_today      date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  v_now        timestamptz := public.bk_now();
  v_deleted    int := 0;
  v_fixed      int := 0;
  v_created    int := 0;
BEGIN
  -- 1. Fix any booked trips that were mistakenly marked EN_ROUTE in the future.
  UPDATE public.trips t
  SET status = 'SCHEDULED'
  WHERE t.status = 'EN_ROUTE'
    AND t.departure_at > v_now + interval '1 hour';
  GET DIAGNOSTICS v_fixed = ROW_COUNT;

  -- 2. Remove ONLY UNBOOKED future trips created during the jumped-ahead sim window
  --    (never deletes any trip with CONFIRMED or PENDING_PAYMENT bookings).
  DELETE FROM public.trips t
  WHERE t.status IN ('SCHEDULED', 'EN_ROUTE')
    AND t.departure_at > v_now
    AND NOT EXISTS (
      SELECT 1
      FROM public.bookings bk
      WHERE bk.trip_id = t.id
        AND bk.status IN ('CONFIRMED', 'PENDING_PAYMENT')
    );
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  -- 3. Clear stale generated_through dates on active repeating schedules & regenerate from TODAY.
  UPDATE public.trip_schedules
  SET generated_through = NULL
  WHERE active = true
    AND valid_until IS NULL;

  SELECT public.bk_extend_open_schedules() INTO v_created;

  RAISE NOTICE '=================================================================';
  RAISE NOTICE 'Clock Reset Sync Complete (today = %)!', v_today;
  RAISE NOTICE '  Fixed future EN_ROUTE -> SCHEDULED : %', v_fixed;
  RAISE NOTICE '  Cleared unbooked stale future trips: %', v_deleted;
  RAISE NOTICE '  Fresh trips created from today     : %', v_created;
  RAISE NOTICE '=================================================================';
END $$;
