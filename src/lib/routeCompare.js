// Group searched trips by their parent bus corridor (e.g. direct "Bogura → Tangail" vs.
// via "Rangpur → Dhaka" or "Rajshahi → Dhaka") and rank shortest journey and lowest fare.
import { lookupPlace } from './map/places.js';
import { haversineKm } from './map/geo.js';

const ROAD_FACTOR = 1.25;
const CORRIDOR_COLORS = ['#0a7d55', '#1d4ed8', '#d97706', '#7c3aed', '#0891b2', '#be185d'];

export function buildCorridorComparison({ from, to, trips = [], roadDistanceKm = null }) {
  if (!trips.length) return [];

  const fromPt = lookupPlace(from);
  const toPt = lookupPlace(to);
  const fallbackKm = roadDistanceKm || (fromPt && toPt ? Math.max(15, Math.round(haversineKm(fromPt, toPt) * ROAD_FACTOR)) : null);

  const byKey = new Map();
  for (const t of trips) {
    const key = `${t.origin}|${t.destination}`;
    const cur = byKey.get(key) || {
      key,
      origin: t.origin,
      destination: t.destination,
      isVia: Boolean(t.via),
      trips: [],
      cheapestFare: Infinity,
      shortestDurationMin: Infinity,
      segmentKm: null,
      bestFareTripId: null,
      bestFareOperator: null,
      bestTimeTripId: null,
      bestTimeOperator: null,
    };
    cur.trips.push(t);
    const fare = Number(t.fare);
    const dur = Number(t.duration_min);
    if (fare < cur.cheapestFare) {
      cur.cheapestFare = fare;
      cur.bestFareTripId = t.trip_id;
      cur.bestFareOperator = t.operator_name;
    }
    if (dur < cur.shortestDurationMin) {
      cur.shortestDurationMin = dur;
      cur.bestTimeTripId = t.trip_id;
      cur.bestTimeOperator = t.operator_name;
    }
    if (t.segment_km && (cur.segmentKm == null || Number(t.segment_km) < cur.segmentKm)) {
      cur.segmentKm = Math.round(Number(t.segment_km));
    }
    byKey.set(key, cur);
  }

  const list = [...byKey.values()].map((c, idx) => {
    const originPoint = lookupPlace(c.origin);
    const destPoint = lookupPlace(c.destination);
    return {
      key: c.key,
      label: `${c.origin} → ${c.destination}`,
      origin: c.origin,
      destination: c.destination,
      originPoint,
      destPoint,
      isVia: c.isVia,
      tripCount: c.trips.length,
      cheapestFare: Math.round(c.cheapestFare),
      shortestDurationMin: Math.round(c.shortestDurationMin),
      segmentKm: c.segmentKm || fallbackKm,
      bestFareTripId: c.bestFareTripId,
      bestFareOperator: c.bestFareOperator,
      bestTimeTripId: c.bestTimeTripId,
      bestTimeOperator: c.bestTimeOperator,
      color: c.isVia ? CORRIDOR_COLORS[(idx % (CORRIDOR_COLORS.length - 1)) + 1] : CORRIDOR_COLORS[0],
    };
  });

  const minFare = Math.min(...list.map((c) => c.cheapestFare));
  const minDur = Math.min(...list.map((c) => c.shortestDurationMin));

  return list
    .map((c) => {
      const isCheapest = c.cheapestFare === minFare;
      const isShortest = c.shortestDurationMin === minDur;
      return {
        ...c,
        isCheapest,
        isShortest,
        isBestBoth: isCheapest && isShortest,
      };
    })
    .sort((a, b) => (b.isBestBoth ? 1 : 0) - (a.isBestBoth ? 1 : 0) || a.cheapestFare - b.cheapestFare || a.shortestDurationMin - b.shortestDurationMin);
}
