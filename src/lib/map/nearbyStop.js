// Nearest-stoppage & local transfer finder for map-based passenger filtering.
// Given any [lat, lng] pickup and drop-off point in Bangladesh, finds the nearest
// bus stop/terminal, estimates local travel distance & time to/from the stop,
// and lists available corridor connections.
import { PLACES } from './places.js';
import { haversineKm } from './geo.js';
import { BUS_TERMINALS } from './terminals.js';

const ROAD_FACTOR = 1.25;
const LOCAL_SPEED_KMH = 22; // realistic urban/district auto/rickshaw/CNG transfer speed

function titleCase(s) {
  return String(s || '')
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

// Build combined candidate stop list (real terminals first, then all district centers).
function allStops() {
  const out = [];
  const seen = new Set();
  for (const [key, t] of Object.entries(BUS_TERMINALS)) {
    const k = key.toLowerCase();
    if (!t?.point || seen.has(k)) continue;
    seen.add(k);
    out.push({ key: k, city: titleCase(k), terminal: t.name, short: t.short, point: t.point });
  }
  for (const [key, pt] of Object.entries(PLACES)) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const k = key.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ key: k, city: titleCase(k), terminal: `${titleCase(k)} Bus Stop`, short: titleCase(k), point: pt });
  }
  return out;
}

const STOP_CATALOG = allStops();

export function findNearestStops(point, limit = 3) {
  if (!Array.isArray(point) || point.length < 2) return [];
  return STOP_CATALOG
    .map((s) => {
      const straightKm = haversineKm(point, s.point);
      const roadKm = Math.round(straightKm * ROAD_FACTOR * 10) / 10;
      const transferMin = Math.max(3, Math.round((roadKm / LOCAL_SPEED_KMH) * 60));
      return { ...s, straightKm: Math.round(straightKm * 10) / 10, roadKm, transferMin };
    })
    .sort((a, b) => a.straightKm - b.straightKm)
    .slice(0, limit);
}

export function planMapJourney(pickupPoint, dropPoint) {
  const pickupStops = findNearestStops(pickupPoint, 3);
  const dropStops = findNearestStops(dropPoint, 3);
  const board = pickupStops[0] || null;
  const drop = dropStops[0] || null;
  const sameStop = board && drop && board.key === drop.key;
  return {
    pickupStops,
    dropStops,
    board,
    drop: sameStop ? (dropStops[1] || drop) : drop,
    sameStop,
  };
}
