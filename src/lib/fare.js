// Kilometre-proportional segment fares. Stops carry no stored distance, so a stop's position along
// the route is the straight-line chain distance between consecutive known stops x 1.25 (the same
// road factor geo.js uses when no routing service answers). Free, no network call.
import { haversineKm } from './map/geo.js';
import { lookupPlace, placeKey } from './map/places.js';

const ROAD_FACTOR = 1.25;

// stops: ordered stop names from the route's start to its end. Returns [{ name, km }] where km is the
// distance from the start, or null for a stop that cannot be located.
export function stopPositions(stops) {
  let last = null;
  let km = 0;
  return stops.map((name) => {
    const point = lookupPlace(name);
    if (!point) return { name, km: null };
    if (last) km += haversineKm(last, point) * ROAD_FACTOR;
    last = point;
    return { name, km };
  });
}

// Fare for riding from `board` to `drop` on a coach whose full fare is `fare`. `approved` maps a stop
// name to the admin-approved fare from the route start to that stop. Returns { fare, km } or null.
// The fare is not rounded; round only for display or payment.
export function segmentFare({ fare, stops, board, drop, approved = {}, routeFare = fare }) {
  const pos = stopPositions(stops).filter((p) => p.km !== null);
  const find = (name) => pos.findIndex((p) => placeKey(p.name) === placeKey(name));
  const b = find(board);
  const d = find(drop);
  if (b < 0 || d < 0 || d <= b || !(Number(fare) > 0)) return null;
  const total = pos[pos.length - 1].km;
  if (!(total > 0)) return null;
  const at = (i) => {
    const key = Object.keys(approved).find((k) => placeKey(k) === placeKey(pos[i].name));
    // An approved stop fare is set against the route's approved fare; a trip published cheaper scales it down.
    if (key !== undefined) return Number(approved[key]) * Number(fare) / Number(routeFare);
    return pos[i].km === total ? Number(fare) : Number(fare) * pos[i].km / total;
  };
  const km = pos[d].km - pos[b].km;
  return { fare: at(d) - at(b), km, totalKm: total };
}

// Cheapest first. Options without a fare are dropped. `saving` is how much cheaper than the dearest.
export function rankOptions(options) {
  const priced = options.filter((o) => o.fare !== null && o.fare !== undefined);
  if (!priced.length) return [];
  const cheapest = Math.min(...priced.map((o) => o.fare));
  const dearest = Math.max(...priced.map((o) => o.fare));
  const fastest = Math.min(...priced.map((o) => o.duration_min));
  const maxAmenities = Math.max(0, ...priced.map((o) => Number(o.amenity_count || 0)));
  return priced
    .map((o) => {
      const amenities = Number(o.amenity_count || 0);
      const badges = [
        ...(o.has_offer ? ['offer'] : []),
        ...(maxAmenities > 0 && amenities === maxAmenities ? ['most_amenities'] : []),
        ...(o.fare === cheapest ? ['cheapest'] : []),
        ...(o.duration_min === fastest && o.fare !== cheapest ? ['fastest'] : []),
      ];
      return {
        ...o,
        badges,
        saving: dearest - o.fare,
      };
    })
    .sort((a, b) => a.fare - b.fare || a.duration_min - b.duration_min);
}

// Default smart ordering for passenger search: active offers first, then most amenities, then lowest fare, then earliest departure.
export function compareRecommended(a, b) {
  const offerDiff = (b.has_offer ? 1 : 0) - (a.has_offer ? 1 : 0);
  if (offerDiff !== 0) return offerDiff;
  const offerPctDiff = Number(b.offer_pct || 0) - Number(a.offer_pct || 0);
  if (offerPctDiff !== 0) return offerPctDiff;
  const amenityDiff = (b.amenities?.length || 0) - (a.amenities?.length || 0);
  if (amenityDiff !== 0) return amenityDiff;
  const fareDiff = Number(a.fare) - Number(b.fare);
  if (fareDiff !== 0) return fareDiff;
  return new Date(a.departure_at) - new Date(b.departure_at);
}

// Ordered stop names for fare maths: the route's start city first, then its stops. A boarding point
// we cannot place on the map (a bus counter inside the start city) counts as the start city.
export function buildStops(origin, rows) {
  const sorted = [...rows].sort((a, b) => a.sequence_order - b.sequence_order);
  return [origin, ...sorted.map((r) => (!lookupPlace(r.stop_name) && r.stop_type !== 'DROPPING' ? origin : r.stop_name))];
}

// Price one passenger leg, never above the trip fare. Returns null when the leg cannot be measured.
export function legPrice({ tripFare, stops, board, drop, approved, routeFare = tripFare }) {
  let leg = segmentFare({ fare: tripFare, stops, board, drop, approved, routeFare });
  // Approved fares that do not fit together (a later stop cheaper than an earlier one): use distance only.
  if (leg && leg.fare <= 0) leg = segmentFare({ fare: tripFare, stops, board, drop });
  if (!leg) return null;
  const fare = Math.max(Math.min(1, Number(tripFare)), Math.min(Number(tripFare), leg.fare));
  return fare > 0 ? { fare, km: leg.km, totalKm: leg.totalKm } : null;
}
