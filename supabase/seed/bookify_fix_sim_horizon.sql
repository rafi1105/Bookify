-- =============================================================================
-- Bookify Simulation Clock & Repeating Schedule Horizon Fix
-- =============================================================================
-- Fixes the exact issue where leaving the 60x simulation clock running jumps
-- past `real_now() + 60 days` (e.g. to Feb 21, 2027), causing Upcoming trips
-- and the Live Map to show 0 buses even though Repeating Schedules are active.
--
-- Safe & idempotent to run in Supabase SQL Editor!
-- =============================================================================

-- 1. Upgrade bk_extend_open_schedules() using Bookify's official public.bk_now()
--    so repeating schedules ALWAYS stay 60 days ahead of the simulation clock.
CREATE OR REPLACE FUNCTION public.bk_extend_open_schedules() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r     record;
  today date := GREATEST(
    (now() AT TIME ZONE 'Asia/Dhaka')::date,
    (public.bk_now() AT TIME ZONE 'Asia/Dhaka')::date
  );
  total int := 0;
BEGIN
  FOR r IN
    SELECT id, generated_through
    FROM public.trip_schedules
    WHERE active
      AND valid_until IS NULL
      AND (generated_through IS NULL OR generated_through < today + 60)
  LOOP
    total := total + public.bk_materialize_schedule(
      r.id,
      GREATEST(COALESCE(r.generated_through + 1, today), today),
      today + 60,
      false
    );
    UPDATE public.trip_schedules
    SET generated_through = today + 60
    WHERE id = r.id;
  END LOOP;

  RETURN total;
END
$$;

REVOKE EXECUTE ON FUNCTION public.bk_extend_open_schedules() FROM public, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.bk_extend_open_schedules() TO service_role;

-- 2. Refill all active repeating schedules right now & show live count!
SELECT public.bk_extend_open_schedules() AS new_trips_created,
       (public.bk_now() AT TIME ZONE 'Asia/Dhaka') AS sim_time_bst,
       (SELECT COUNT(*) FROM public.trips WHERE status IN ('SCHEDULED','BOARDING','DELAYED','EN_ROUTE')) AS active_trips_now;
