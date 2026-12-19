// Automatic intermediate-district detection along any Bangladesh intercity route.
// Used when a route does not have every highway district explicitly seeded in route_stops,
// so passengers searching e.g. "Rajshahi → Tangail" can board a "Rajshahi → Dhaka" bus.
import { PLACES, lookupPlace, placeKey } from './places.js';
import { haversineKm } from './geo.js';

export const STOP_DWELL_MIN = 10; // realistic 10-minute boarding/dropping stop per district

const PRETTY_NAMES = {
  dhaka: 'Dhaka', chattogram: 'Chattogram', "cox's bazar": "Cox's Bazar", sylhet: 'Sylhet',
  rajshahi: 'Rajshahi', khulna: 'Khulna', barishal: 'Barishal', rangpur: 'Rangpur',
  mymensingh: 'Mymensingh', bogura: 'Bogura', cumilla: 'Cumilla', gazipur: 'Gazipur',
  narayanganj: 'Narayanganj', tangail: 'Tangail', jamalpur: 'Jamalpur', sherpur: 'Sherpur',
  netrokona: 'Netrokona', kishoreganj: 'Kishoreganj', manikganj: 'Manikganj', munshiganj: 'Munshiganj',
  narsingdi: 'Narsingdi', faridpur: 'Faridpur', gopalganj: 'Gopalganj', madaripur: 'Madaripur',
  shariatpur: 'Shariatpur', rajbari: 'Rajbari', brahmanbaria: 'Brahmanbaria', chandpur: 'Chandpur',
  lakshmipur: 'Lakshmipur', noakhali: 'Noakhali', feni: 'Feni', khagrachhari: 'Khagrachhari',
  rangamati: 'Rangamati', bandarban: 'Bandarban', habiganj: 'Habiganj', moulvibazar: 'Moulvibazar',
  sunamganj: 'Sunamganj', natore: 'Natore', naogaon: 'Naogaon', 'chapai nawabganj': 'Chapai Nawabganj',
  pabna: 'Pabna', sirajganj: 'Sirajganj', joypurhat: 'Joypurhat', dinajpur: 'Dinajpur',
  thakurgaon: 'Thakurgaon', panchagarh: 'Panchagarh', nilphamari: 'Nilphamari', lalmonirhat: 'Lalmonirhat',
  kurigram: 'Kurigram', gaibandha: 'Gaibandha', jashore: 'Jashore', satkhira: 'Satkhira',
  bagerhat: 'Bagerhat', narail: 'Narail', magura: 'Magura', jhenaidah: 'Jhenaidah',
  kushtia: 'Kushtia', chuadanga: 'Chuadanga', meherpur: 'Meherpur', bhola: 'Bhola',
  patuakhali: 'Patuakhali', barguna: 'Barguna', pirojpur: 'Pirojpur', jhalokathi: 'Jhalokathi',
  sreemangal: 'Sreemangal', savar: 'Savar', kuakata: 'Kuakata', teknaf: 'Teknaf', benapole: 'Benapole', saidpur: 'Saidpur', tetulia: 'Tetulia',
};

// Comprehensive Bangladesh intercity highway corridors (Dhaka as main hub + regional cross-country).
const HIGHWAY_CORRIDORS = [
  // N1: Dhaka ↔ Chattogram ↔ Cox's Bazar ↔ Teknaf
  ['dhaka', 'narayanganj', 'cumilla', 'feni', 'chattogram', "cox's bazar", 'teknaf'],
  // Hill Tracts via Chattogram
  ['dhaka', 'narayanganj', 'cumilla', 'feni', 'chattogram', 'bandarban'],
  ['dhaka', 'narayanganj', 'cumilla', 'feni', 'chattogram', 'rangamati'],
  ['dhaka', 'narayanganj', 'cumilla', 'feni', 'chattogram', 'khagrachhari'],
  // Noakhali / Lakshmipur / Chandpur
  ['dhaka', 'narayanganj', 'cumilla', 'noakhali', 'lakshmipur'],
  ['dhaka', 'narayanganj', 'munshiganj', 'chandpur'],
  // N2: Dhaka ↔ Sylhet ↔ Sunamganj
  ['dhaka', 'narsingdi', 'brahmanbaria', 'habiganj', 'sreemangal', 'moulvibazar', 'sylhet', 'sunamganj'],
  // N3: Dhaka ↔ Mymensingh ↔ Jamalpur / Sherpur / Netrokona
  ['dhaka', 'gazipur', 'mymensingh', 'jamalpur', 'sherpur'],
  ['dhaka', 'gazipur', 'mymensingh', 'netrokona'],
  ['dhaka', 'gazipur', 'kishoreganj'],
  // N5 / N6: North Bengal (Dhaka ↔ Tangail ↔ Sirajganj ↔ Bogura / Rajshahi / Rangpur / Dinajpur / Panchagarh)
  ['rajshahi', 'natore', 'sirajganj', 'tangail', 'gazipur', 'savar', 'dhaka'],
  ['chapai nawabganj', 'rajshahi', 'natore', 'sirajganj', 'tangail', 'gazipur', 'savar', 'dhaka'],
  ['rangpur', 'gaibandha', 'bogura', 'sirajganj', 'tangail', 'gazipur', 'savar', 'dhaka'],
  ['tetulia', 'panchagarh', 'thakurgaon', 'dinajpur', 'saidpur', 'rangpur', 'gaibandha', 'bogura', 'sirajganj', 'tangail', 'dhaka'],
  ['nilphamari', 'saidpur', 'rangpur', 'gaibandha', 'bogura', 'sirajganj', 'tangail', 'dhaka'],
  ['lalmonirhat', 'kurigram', 'rangpur', 'gaibandha', 'bogura', 'sirajganj', 'tangail', 'dhaka'],
  ['joypurhat', 'naogaon', 'bogura', 'sirajganj', 'tangail', 'gazipur', 'savar', 'dhaka'],
  ['pabna', 'sirajganj', 'tangail', 'gazipur', 'savar', 'dhaka'],
  ['meherpur', 'chuadanga', 'kushtia', 'rajbari', 'faridpur', 'manikganj', 'savar', 'dhaka'],
  // N8: Padma Bridge / South-West (Dhaka ↔ Khulna / Jashore / Benapole / Satkhira / Barishal / Kuakata)
  ['satkhira', 'khulna', 'narail', 'gopalganj', 'faridpur', 'madaripur', 'munshiganj', 'dhaka'],
  ['bagerhat', 'khulna', 'narail', 'gopalganj', 'faridpur', 'madaripur', 'munshiganj', 'dhaka'],
  ['benapole', 'jashore', 'narail', 'gopalganj', 'faridpur', 'madaripur', 'munshiganj', 'dhaka'],
  ['magura', 'jhenaidah', 'faridpur', 'manikganj', 'savar', 'dhaka'],
  ['kuakata', 'patuakhali', 'barishal', 'jhalokathi', 'pirojpur', 'madaripur', 'munshiganj', 'dhaka'],
  ['barguna', 'patuakhali', 'barishal', 'madaripur', 'faridpur', 'munshiganj', 'dhaka'],
  ['shariatpur', 'madaripur', 'munshiganj', 'dhaka'],
  // Cross-country regional corridors
  ['rajshahi', 'natore', 'bogura', 'rangpur'],
  ['khulna', 'jashore', 'jhenaidah', 'kushtia', 'pabna', 'natore', 'rajshahi'],
  ['sylhet', 'moulvibazar', 'habiganj', 'brahmanbaria', 'cumilla', 'feni', 'chattogram', "cox's bazar"],
  ['rajshahi', 'natore', 'sirajganj', 'tangail', 'dhaka', 'cumilla', 'feni', 'chattogram'],
  ['rangpur', 'bogura', 'sirajganj', 'tangail', 'dhaka', 'cumilla', 'feni', 'chattogram'],
  ['khulna', 'faridpur', 'dhaka', 'cumilla', 'feni', 'chattogram'],
];

function canonicalKey(city) {
  const pt = lookupPlace(city);
  if (!pt) return placeKey(city);
  for (const [k, coords] of Object.entries(PLACES)) {
    if (coords[0] === pt[0] && coords[1] === pt[1]) return k;
  }
  return placeKey(city);
}

// Returns ordered list of intermediate district names along origin → destination.
export function districtsAlongRoute(origin, destination) {
  const oKey = canonicalKey(origin);
  const dKey = canonicalKey(destination);
  if (!oKey || !dKey || oKey === dKey) return [];

  for (const chain of HIGHWAY_CORRIDORS) {
    const oi = chain.indexOf(oKey);
    const di = chain.indexOf(dKey);
    if (oi >= 0 && di >= 0 && oi !== di) {
      const slice = oi < di ? chain.slice(oi + 1, di) : chain.slice(di + 1, oi).reverse();
      return slice.map((k) => PRETTY_NAMES[k] || k);
    }
  }

  // Fallback geometry check: any district within 30 km of the straight corridor segment.
  const oPt = lookupPlace(origin);
  const dPt = lookupPlace(destination);
  if (!oPt || !dPt) return [];
  const totalKm = haversineKm(oPt, dPt);
  if (totalKm < 40) return [];

  const hits = [];
  for (const [k, pt] of Object.entries(PLACES)) {
    if (k === oKey || k === dKey || !PRETTY_NAMES[k]) continue;
    const fromO = haversineKm(oPt, pt);
    const toD = haversineKm(pt, dPt);
    const detour = (fromO + toD) - totalKm;
    if (detour <= Math.min(28, totalKm * 0.12) && fromO >= 18 && toD >= 18) {
      hits.push({ name: PRETTY_NAMES[k], dist: fromO });
    }
  }
  return hits.sort((a, b) => a.dist - b.dist).slice(0, 6).map((h) => h.name);
}

// Check if a bus running routeOrigin → routeDestination passes through searchFrom → searchTo in order.
// Returns { boardAt, dropAt, km, totalKm, ratio, stops } or null.
export function matchCorridorLeg({ routeOrigin, routeDestination, searchFrom, searchTo }) {
  const rO = canonicalKey(routeOrigin);
  const rD = canonicalKey(routeDestination);
  const sF = canonicalKey(searchFrom);
  const sT = canonicalKey(searchTo);
  if (!rO || !rD || !sF || !sT || sF === sT) return null;
  if (rO === sF && rD === sT) return null; // direct trip, not a via match

  const intermediates = districtsAlongRoute(routeOrigin, routeDestination);
  const fullChain = [rO, ...intermediates.map(canonicalKey), rD];
  const fullNames = [routeOrigin, ...intermediates, routeDestination];

  const fi = fullChain.indexOf(sF);
  const ti = fullChain.indexOf(sT);
  if (fi < 0 || ti < 0 || ti <= fi) return null;

  let totalKm = 0;
  let legKm = 0;
  for (let i = 0; i < fullChain.length - 1; i += 1) {
    const a = lookupPlace(fullNames[i]);
    const b = lookupPlace(fullNames[i + 1]);
    if (!a || !b) continue;
    const seg = haversineKm(a, b) * 1.25;
    totalKm += seg;
    if (i >= fi && i < ti) legKm += seg;
  }
  if (!(totalKm > 0) || !(legKm > 0)) return null;

  return {
    boardAt: fullNames[fi],
    dropAt: fullNames[ti],
    km: Math.round(legKm),
    totalKm: Math.round(totalKm),
    ratio: legKm / totalKm,
    stopsPassed: Math.max(0, ti - fi - 1),
    dwellMin: Math.max(0, ti - fi - 1) * STOP_DWELL_MIN,
    stops: fullNames.slice(fi, ti + 1),
  };
}
