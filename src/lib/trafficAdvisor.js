// Traffic-aware departure-time advisor powered by Bookify's seeded highway traffic simulator.
// Uses the exact same route key (`origin|destination`) and `createRun`/`advance` simulation as the
// Live Map, Vendor Alerts, and Admin Alerts so every screen shows identical numbers.
import { createRun, advance, jamsAt } from './map/trafficSim.js';
import { haversineKm } from './map/geo.js';
import { lookupPlace } from './map/places.js';

const ROAD_FACTOR = 1.25;
const MIN = 60000;

export const TRAFFIC_WINDOWS = [
  { id: 'night', label: 'Before 6 AM', short: '12–6 AM', sampleHour: 4 },
  { id: 'morning', label: '6 AM – 12 PM', short: '6 AM–12 PM', sampleHour: 9 },
  { id: 'afternoon', label: '12 – 6 PM', short: '12–6 PM', sampleHour: 15 },
  { id: 'evening', label: 'After 6 PM', short: '6 PM–12 AM', sampleHour: 21 },
];

export function estimateRouteKm(origin, destination) {
  const a = lookupPlace(origin);
  const b = lookupPlace(destination);
  if (!a || !b) return 220;
  return Math.max(25, Math.round(haversineKm(a, b) * ROAD_FACTOR));
}

// Same key format as tracking.js and incidents.js so PRNG jams match across Vendor, Admin & Passenger.
export function routeTrafficKey(origin, destination) {
  return `${String(origin || '').trim()}|${String(destination || '').trim()}`.toLowerCase();
}

// Simulate the actual trip run from departure to arrival using the exact same engine as the Live Map.
// Returns real simulated delay minutes, jam counts encountered, and smoothness score (0-100).
export function forecastTrafficAt({ origin, destination, departureAt, durationMin = 300, lengthKm }) {
  const km = lengthKm || estimateRouteKm(origin, destination);
  const key = routeTrafficKey(origin, destination);
  const durMin = Math.max(30, Number(durationMin) || 300);
  const startMs = new Date(departureAt).getTime();
  const schedArrMs = startMs + durMin * MIN;

  const run = createRun({ key, lengthKm: km, durationMin: durMin, departMs: startMs, jams: true });
  const maxMs = Math.max(durMin * 3, durMin + 240) * MIN;
  const stepMs = 60000; // 1 simulated minute per step for fast server-side evaluation
  let elapsed = 0;
  let pos = { km: 0, arrived: false };

  while (elapsed < maxMs && !pos.arrived) {
    elapsed += stepMs;
    pos = advance(run, elapsed);
  }

  const delayMin = Math.max(0, Math.round((startMs + elapsed - schedArrMs) / MIN));
  const jamsNow = jamsAt(key, km, startMs + (durMin * MIN) * 0.5, { enabled: true });
  const heavyHits = jamsNow.filter((j) => j.level === 'heavy').length;
  const modHits = jamsNow.filter((j) => j.level === 'moderate').length;

  const level = delayMin >= 45 ? 'heavy' : delayMin >= 15 ? 'moderate' : 'clear';
  const score = Math.max(12, Math.min(100, Math.round(100 - delayMin * 0.9)));
  return { delayMin, level, score, heavyJams: heavyHits, moderateJams: modHits };
}

// Analyse all 4 time-of-day windows for a route & date, plus pick the single best window.
export function buildTrafficAdvisory({ origin, destination, date, avgDurationMin = 300 }) {
  const km = estimateRouteKm(origin, destination);
  const windows = TRAFFIC_WINDOWS.map((w) => {
    const hh = String(w.sampleHour).padStart(2, '0');
    const depIso = `${date}T${hh}:00:00+06:00`;
    const fx = forecastTrafficAt({ origin, destination, departureAt: depIso, durationMin: avgDurationMin, lengthKm: km });
    return {
      ...w,
      ...fx,
    };
  });

  const sorted = [...windows].sort((a, b) => a.delayMin - b.delayMin || b.score - a.score);
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  const summary = best.level === 'clear'
    ? `Roads look smoothest ${best.label.toLowerCase()} (~+${best.delayMin} min est. delay).${worst.delayMin - best.delayMin >= 10 ? ` Avoid ${worst.label.toLowerCase()} (~+${worst.delayMin} min slower).` : ''}`
    : `Simulated highway jams expected today. ${best.label} is the fastest window (~+${best.delayMin} min est. delay).`;

  return {
    distanceKm: km,
    bestWindowId: best.id,
    bestWindowLabel: best.label,
    worstWindowId: worst.id,
    summary,
    windows,
    simulated: true,
  };
}
