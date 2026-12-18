# Smart routes, fares, delay alerts, coupons and analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Segment-fare route options, vendor delay alerts with replacement suggestion, assigned-bus marker, coupons, analytics.

**Architecture:** One new migration `20261218120000_bookify_smart.sql` (idempotent, owner applies) holds all SQL functions; thin Next API routes call them with `db().rpc`; React components add the UI. Tests run Postgres in-process via `test/helpers.js` `freshDatabase`.

**Tech Stack:** Next pages router, Supabase Postgres, node --test, external CSS in `src/styles`.

**Spec:** `docs/superpowers/specs/2026-12-18-smart-routes-analytics-design.md`

## Global Constraints
- Work on `main`; never push, no PR. No demo/seed data. Schema only via the migration file; never run it on Supabase.
- No Tailwind, no inline styles; CSS in `src/styles/*.css`. Free tiers only; no AI/LLM, no paid services.
- Segment fare = trip fare x (segment km / total route km); keep decimals, round to 2 places only for display/payment. An admin-approved stop fare replaces the proportional value.
- New functions: `security definer`, `set search_path = ''`, execute granted to `service_role` only (like `bk_search_via`).

## Review Focus
- Stop with no km data: fall back to `travel_time_min` proportion; if neither, no segment fare (option hidden, not a wrong price).
- Boarding stop after dropping stop, or same stop: no option.
- Delay changes twice for one trip: one notification updated, not a spam stack.
- Coupon used twice, expired, or over its limit: rejected server-side, total never negative.
- Replacement suggestion must not offer a bus already assigned in the overlapping window.

---
### Task 1: Migration base + segment fare
**Files:** Create `supabase/migrations/20261218120000_bookify_smart.sql`, `test/smart.test.js`; Modify `test/helpers.js` (export `SMART` filename).
**Interfaces:** Produces `route_stops.distance_from_start_km numeric`, `public.bk_segment_fare(p_trip uuid, p_board text, p_drop text) returns numeric` (null when not computable).
- [ ] Write failing tests in `test/smart.test.js`: migration applies twice; route Dhaka to Bogura fare 800, km 400, stop Tangail at 160 km => `bk_segment_fare(trip,'Dhaka','Tangail') = 320`; km missing uses travel_time ratio; reversed stops => null; unknown stop => null.
- [ ] Run `node --test test/smart.test.js`; expect FAIL.
- [ ] Implement column + function (km from `distance_from_start_km`, else `travel_time_min / total` ratio, else null).
- [ ] Run; expect PASS. Commit.

### Task 2: Stop fare proposals (vendor proposes, admin approves)
**Files:** Modify migration, `test/smart.test.js`; Create `pages/api/operator/stop-fares.js`, `pages/api/admin/stop-fares/index.js`, `pages/api/admin/stop-fares/[id].js`, `pages/admin/stop-fares.jsx`; Modify `src/components/OperatorShell.jsx`, `AdminShell.jsx` (nav links), `pages/operator/routes.jsx` (propose form).
**Interfaces:** Produces table `stop_fare_proposals(id, permission_id, stop_name, proposed_fare, status, admin_note, decided_at)`, `bk_propose_stop_fare(p_vendor uuid, p_permission uuid, p_stop text, p_fare numeric)`, `bk_decide_stop_fare(p_admin uuid, p_id uuid, p_approve boolean, p_note text)`. `bk_segment_fare` uses the latest APPROVED fare for the dropping stop (fare from route start) when present.
- [ ] Tests: proposal PENDING does not change `bk_segment_fare`; after approval it does; rejected does not; a vendor cannot propose on another vendor's permission; fare outside 50..20000 rejected.
- [ ] Run (FAIL), implement SQL + API routes + pages, run (PASS). Commit.

### Task 3: Route options search
**Files:** Modify migration, `pages/api/search.js`, `src/components/BusList.jsx`; Test `test/smart.test.js`.
**Interfaces:** Produces `bk_search_options(p_from text, p_to text, p_date date)` rows: trip_id, board_at, drop_at, segment_fare, segment_km, segment_duration_min, is_direct. API returns `options` ranked with `badge` in ('cheapest','fastest') and `saving_vs_direct`.
- [ ] Tests: direct and pass-through coaches both returned with segment fares; cheapest/fastest badge assigned; trip with null fare is omitted.
- [ ] Implement SQL (extends `bk_search_via` logic) and rank in `search.js`; BusList shows badge and fare difference. Run tests. Commit.

### Task 4: Assigned-bus marker
**Files:** Modify migration, `pages/api/operator/buses/index.js`, `pages/operator/trips.jsx`; Test.
**Interfaces:** Produces `bk_bus_assignments(p_vendor uuid, p_from timestamptz, p_to timestamptz)` returning bus_id, trip_id, departure_at; buses API accepts `?at=ISO&minutes=N` and adds `assigned: {trip_id, departure_at}|null`.
- [ ] Tests: a bus with an overlapping trip is flagged; a bus free again after the route duration is not.
- [ ] Implement; in the Publish trips bus `<option>` prefix "Assigned" with time (icon in a surrounding list/legend using lucide `CalendarClock`). Commit.

### Task 5: Delay notifications and replacement suggestion
**Files:** Modify migration, `pages/api/operator/overview.js`; Create `pages/api/operator/notifications.js`, `src/components/NotificationBell.jsx`; Modify `OperatorShell.jsx`, `src/styles/components.css`; Test.
**Interfaces:** Produces table `notifications(id, vendor_id, kind, trip_id, title, body, payload jsonb, created_at, read_at)` unique on (trip_id, kind) for open delay alerts; `bk_delay_notify()` invoked at the end of `bk_sync_trip_status`; payload `{delay_min, replacements:[{bus_id,name,reg_no}]}`.
- [ ] Tests: delay creates one notification; second delay change updates it; ending the delay leaves it readable; replacements exclude busy buses and other classes.
- [ ] Implement; bell shows unread count and list, mark-read endpoint. Commit.

### Task 6: Coupons
**Files:** Modify migration, `pages/api/bookings/index.js`, checkout page; Create `pages/api/coupons/validate.js`, admin coupon page; Test.
**Interfaces:** `bk_apply_coupon(p_user uuid, p_code text, p_amount numeric) returns table(discount numeric, coupon_id uuid)`; `bookings.discount_amount`.
- [ ] Tests: percent and flat, expiry, global limit, per-user limit, total never below 0, reuse blocked.
- [ ] Implement; checkout shows applied discount. Commit.

### Task 7: Analytics
**Files:** Modify migration; Create `pages/api/admin/analytics.js`, `pages/api/operator/analytics.js`, `src/components/AnalyticsView.jsx`; Modify admin and operator overview pages; Test.
**Interfaces:** `bk_analytics(p_vendor uuid, p_from date, p_to date)` returns by route and day: revenue, seats_sold, seats_total, refunds; `bk_demand_by_weekday(p_vendor uuid, p_route uuid)` weighted average of last 8 weeks (weights 8..1).
- [ ] Tests: revenue excludes unpaid/expired; occupancy ratio; weekday weighting numeric check; vendor sees only own data.
- [ ] Implement; use the `dataviz` skill palette for charts. Commit.

### Task 8: Verify and deliver
- [ ] `npm test`, `npx oxlint`, `npx next build`; fix failures only in failing files. Bundle `git bundle create bookify-smart.bundle main` + patch into `/mnt/project-files/bookify-smart/`. Update memory note.
