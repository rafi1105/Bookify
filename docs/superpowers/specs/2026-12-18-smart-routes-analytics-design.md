# Smart routes, fare comparison, discounts, analytics and delay alerts: design

Status: awaiting owner approval. Date: 2026-12-18.

## Intent
Make Bookify feel smart and help users, vendors and admins decide better, with no AI/LLM, no paid service, nothing beyond the Vercel and Supabase free tiers. Everything is SQL, statistics and graph algorithms.

## Goals
1. **Multi-stop routes and fare comparison.** A user searching A to B (e.g. Dhaka to Tangail) sees the 2 to 3 best options, including coaches that do not start or end at those places but pass through them (Dhaka to Rajshahi, Dhaka to Bogura). Each option shows the fare for that segment, so the user can compare cost.
2. **Fare is kilometre-proportional.** Segment fare = full trip fare x (km from boarding stop to dropping stop / total route km). A vendor may propose a different fare for a stop, but it only takes effect after an admin approves it (same pattern as route fare requests in `route_permissions`); until then the km-proportional fare applies. The value is kept as a decimal (rounded to 2 places for display and payment, comparisons use the unrounded value).
3. **Delay alerts for vendors.** When a trip is delayed (previous-trip cause or traffic), the vendor gets an in-app notification: which bus, how late, and a suggestion to run an available replacement bus of the same class (idle bus, free for the slot).
4. **"Already assigned" marker in bus selection.** In the Publish trips bus list, buses already scheduled on that date/time window show a booked/assigned icon and label, so the vendor can tell which are free. Busy buses stay selectable only if the existing overlap rule allows it.
5. **Discounts.** Coupon codes (use the existing unused `coupons` table), applied at checkout, validated server-side.
6. **Analytics (first step).** Admin and vendor dashboards: revenue, occupancy, refund rate by route and period; a demand view by weekday from past bookings (weighted average of the last 8 weeks).

## Non-goals
Vendor-set per-stop fares without admin approval, AI/LLM or voice, paid maps/SMS/email providers, automatic price changes without vendor approval, ML model training.

## Anti-goals
Anything that breaks the free tier; showing fake or simulated numbers as real; changing fares after booking.

## Constraints (from project rules)
Work on `main`, never push or PR, no demo data, schema changes only as SQL migration files the owner applies, external CSS in `src/styles`, no Tailwind, no inline styles. Searches and dashboards use `security definer` RPCs granted to `service_role` only, like `bk_search_via`.

## Approaches considered
- **A. SQL-only (chosen).** Segment search, fare split, notifications and analytics as Postgres functions plus thin API routes. Free, testable, fits current style (`bk_search_via`). Trade-off: graph search over stops stays simple (single-bus segments plus at most one transfer).
- B. Graph in Node (load stops, run Dijkstra per request). Flexible but loads many rows per request and is harder on serverless free limits.
- C. Precomputed route graph table refreshed by cron. Fastest at scale, more moving parts than needed now.

Transfers: start with direct and pass-through coaches (one bus). Two-bus journeys with one transfer are a second step inside this feature only if time allows; the option list sorts by cheapest, fastest, fewest changes.

## Design
- **Data (one new migration, owner applies):** `route_stops.distance_from_start_km` (filled from the route geometry already in `src/server/geo.js`, or by proportion of `travel_time_min` where km is missing); `stop_fare_proposals` table (vendor, permission, stop, proposed fare, status PENDING/APPROVED/REJECTED, admin note; approved fare is used by `bk_segment_fare` instead of the proportional value) with a vendor form and an admin approvals tab; `notifications` table (user/vendor id, kind, title, body, trip_id, read_at); coupon columns completed if missing (percent/amount, validity, usage limit, per-user limit); `bookings.discount_amount`.
- **Functions:** `bk_segment_fare(trip, from_stop, to_stop)`; `bk_search_options(from, to, date)` returning direct and pass-through options with segment fare, duration and comparison to the cheapest; `bk_delay_notify()` called from the existing trip-delay sync (`bk_sync_trip_status`) creating one notification per trip per delay change, with a replacement suggestion from idle same-class buses; `bk_apply_coupon`; analytics views as RPCs.
- **UI:** search results show up to 3 ranked options with "cheapest / fastest" badges and fare difference; vendor notification bell and list; bus select shows an "Assigned" icon with the trip time; checkout coupon field; analytics cards and charts on admin and vendor overview.
- **Tests:** `node --test` for fare maths (float cases, rounding), option ranking, coupon rules, delay notification dedupe, bus-assigned flag, plus migration text checks like the existing tests.

## Left to the builder
Exact coupon column names; chart styling; how to backfill `distance_from_start_km` for existing stops.

## Phases
1. Segment fares and options search, assigned-bus marker. 2. Delay notifications and replacement suggestion. 3. Coupons. 4. Analytics and demand view. Each ends with tests and a bundle for the owner.
