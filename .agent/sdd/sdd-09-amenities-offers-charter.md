# SDD-09: Search Offers & Amenities, Bus Details Quick Assign, and Custom Vacation Charter

Status: active · 19 December 2026.

## 1. Passenger Search: Offers & Amenities
- **Offers detection (`GET /api/search`)**:
  - For each trip with a `permission_id`, compare `trip.fare` (or scaled segment fare for `via` trips) against the route permission's `approved_fare`.
  - When `trip.fare < regular_fare`, mark `has_offer = true`, `offer_saving = round(regular_fare - trip.fare)`, `offer_pct = round((regular_fare - trip.fare) / regular_fare * 100)`.
  - Return active, non-expired platform coupons in `offers[]` so passengers can see promo codes on the search results page.
- **Amenities & smart ranking**:
  - Count `amenity_count = amenities.length`.
  - Tag trips tied at the highest `amenity_count` (> 0) with `'most_amenities'` and discounted trips with `'offer'`.
  - Default sort (`recommended`): `has_offer` DESC, `amenity_count` DESC, `fare` ASC, `departure_at` ASC.
  - Additional sort options: `amenities` (Most amenities), `fare` (Lowest fare), `time` (Earliest departure), `duration` (Shortest trip), `seats` (Most seats left).
- **Filters (`/search`)**:
  - Add "Special offers only" checkbox filter.
  - Add "Amenities" multi-select checkbox filter derived from available amenities in the results.

## 2. Bus Details Quick Assignment & Controls (`/operator/buses/[id]`)
- **Quick Trip Assignment**:
  - Operators can click "Assign to trip" from the Bus Details header or from the "Current position" panel when the bus is parked/available.
  - Opens a scheduling modal pre-bound to this bus (`bus.id`), filtered to approved routes matching `bus.busType`, submitting to `POST /api/operator/trips`.
- **Quick Status / Condition Update**:
  - Operators and admins can update bus availability (`ACTIVE` / `OFF_DUTY`) and live condition (`NORMAL`, `IN_TRAFFIC`, `ACCIDENT`, `BREAKDOWN`) directly from Bus Details via `PATCH /api/operator|admin/buses/:id`.
- **Charter Settings on Bus**:
  - Add `charter_enabled` (boolean) and `charter_rate_per_day` (numeric(10,2)) to `buses`.
  - Editable in `EditBusModal` and displayed in Bus Details.

## 3. Custom Vacation / Charter Bus Requests & Discussion
- **Schema (`20261219150000_bookify_charter_offers.sql`)**:
  - `public.charter_requests`: stores passenger's custom vacation trip request to a vendor (optional preferred/assigned `bus_id`, `origin`, `destination`, `start_date`, `end_date`, `passenger_count`, `bus_type`, `amenities[]`, `notes`, `contact_name`, `contact_phone`, `estimated_price`, `quoted_price`, `status`).
  - `public.charter_messages`: threaded discussion between `PASSENGER` and `OPERATOR` on a `charter_request`, optionally recording a `quoted_price` snapshot.
  - RLS enabled on all new tables; access restricted to `service_role`.
- **Pricing Estimator (`src/lib/charter.js`)**:
  - Calculates transparent total trip price estimate: `days * dailyRate` where `dailyRate` uses the bus's `charter_rate_per_day` if configured, or standard class rate (`NON_AC`: 12000, `AC_ECONOMY`: 18000, `AC_BUSINESS`: 22000, `SLEEPER`: 25000, `DOUBLE_DECKER`: 28000 BDT/day).
- **APIs**:
  - `GET /api/charters/options`: public list of active operators and their buses with charter availability and estimated daily rates.
  - `GET/POST /api/charters`: passenger's charter requests & submission.
  - `GET/POST/PATCH /api/charters/[id]`: passenger views thread, sends discussion message, accepts vendor quote, or cancels.
  - `GET /api/operator/charters`: vendor's incoming charter requests.
  - `GET/POST/PATCH /api/operator/charters/[id]`: vendor views thread & free buses, sends discussion message, submits total trip price quote + assigns bus, or declines.
- **UI**:
  - Passenger page: `/charter` (linked from Header).
  - Operator page: `/operator/charters` (linked from OperatorShell).
  - Strict external CSS only in `src/styles/pages.css` (no Tailwind, no inline styles).
