import { db, unwrap } from './db.js';
import { HttpError } from './http.js';
import { syncTripStatus } from './tripSync.js';
import { calculateDelayRecovery } from '../lib/delayRecovery.js';
import { rankStandbyFleet } from '../lib/standbyPlanner.js';
import { resolveTerminal } from '../lib/map/terminals.js';
import { advance, createRun, remainingMs } from '../lib/map/trafficSim.js';
import { haversineKm } from '../lib/map/geo.js';
import { lookupPlace } from '../lib/map/places.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

const PROTOCOLS = {
  ACCIDENT: {
    severity: 'CRITICAL',
    label: 'Accident',
    steps: [
      'Confirm passenger and crew safety immediately and contact emergency services if needed.',
      'Assign a free standby bus below to rescue/transfer passengers or cover the next departure.',
      'If the journey cannot continue, cancel the affected trip so passengers receive full refunds.',
    ],
  },
  BREAKDOWN: {
    severity: 'CRITICAL',
    label: 'Breakdown',
    steps: [
      'Dispatch roadside mechanical support to the bus location.',
      'Swap to a free same-class standby bus below so passengers experience minimal delay.',
      'Keep the bus Off duty after clearing the trip until maintenance approves it.',
    ],
  },
  IN_TRAFFIC: {
    severity: 'WARNING',
    label: 'Heavy traffic',
    steps: [
      'Monitor the live map ETA and keep waiting boarding passengers informed.',
      'If turnaround time will be missed, assign a free standby bus for the next scheduled trip.',
      'Mark the bus Normal once traffic clears so arrival times return to schedule.',
    ],
  },
};

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}

function simNowFromClock(sim) {
  if (!sim || !sim.speed || sim.speed <= 1 || !sim.real_anchor || !sim.sim_anchor) return Date.now();
  return Date.parse(sim.sim_anchor) + (Date.now() - Date.parse(sim.real_anchor)) * Number(sim.speed);
}

// Compute live simulated highway traffic delay for a running trip (same math as Live Map).
function simulatedTrafficDelay(trip, simNow) {
  if (!trip?.origin || !trip?.destination || !trip?.departure_at || !trip?.arrival_at) return null;
  const fromPt = lookupPlace(trip.origin);
  const toPt = lookupPlace(trip.destination);
  if (!fromPt || !toPt) return null;
  const lengthKm = Math.max(15, haversineKm(fromPt, toPt) * 1.25);
  const departMs = Date.parse(trip.departure_at);
  const schedArrMs = Date.parse(trip.arrival_at);
  const durationMin = Math.max(30, Math.round((schedArrMs - departMs) / 60000));
  const movingMs = Math.max(0, simNow - departMs);
  if (movingMs <= 0) return null;

  const key = `${trip.origin}|${trip.destination}`.toLowerCase();
  const run = createRun({ key, lengthKm, durationMin, departMs, jams: true });
  const pos = advance(run, movingMs);
  if (pos.arrived) return null;
  const etaMs = simNow + remainingMs(run, pos.km, simNow);
  const delayMin = Math.round((etaMs - schedArrMs) / 60000);
  if (delayMin <= 15) return null;
  return {
    delayMin,
    speedKmh: Math.round(pos.speedKmh),
    etaIso: new Date(etaMs).toISOString(),
    scheduledArrivalIso: new Date(schedArrMs).toISOString(),
  };
}

// Enrich fleet status rows with real-time simulated highway traffic delays so Fleet Playground
// matches Live Map and Alerts 100%.
export async function enrichFleetWithTraffic(fleet) {
  const sim = await db().from('sim_clock').select('speed, real_anchor, sim_anchor').maybeSingle().then(unwrap).catch(() => null);
  const simNow = simNowFromClock(sim);
  return fleet.map((b) => {
    if (!b.current_trip) return b;
    const d = simulatedTrafficDelay(b.current_trip, simNow);
    if (!d) return b;
    const isManual = ['ACCIDENT', 'BREAKDOWN', 'IN_TRAFFIC'].includes(b.condition);
    return {
      ...b,
      state: isManual ? b.state : 'IN_TRAFFIC',
      sim_delay_min: d.delayMin,
      sim_speed_kmh: d.speedKmh,
      sim_eta_at: d.etaIso,
      sim_scheduled_arrival_at: d.scheduledArrivalIso,
      condition_note: b.condition_note || `Heavy traffic on Live Map (${d.speedKmh} km/h · ${d.delayMin} min late)`,
    };
  });
}

// Build live incidents (ACCIDENT, BREAKDOWN, IN_TRAFFIC, plus live simulated traffic delays)
// for one vendor or all vendors (vendorId = null). Includes affected trip, real-world protocol,
// break recovery calculation, and eligible free standby replacement buses.
export async function loadIncidents(vendorId = null) {
  await syncTripStatus();

  const [rawFleet, sim] = await Promise.all([
    db().rpc('bk_fleet_status', { p_vendor: vendorId }).then(unwrap),
    db().from('sim_clock').select('speed, real_anchor, sim_anchor').maybeSingle().then(unwrap).catch(() => null),
  ]);
  const simNow = simNowFromClock(sim);

  // Enrich every fleet row with its real vendor_id/operator_id from public.buses so
  // cross-company buses can NEVER leak into swap suggestions (even in the Admin view).
  const allIds = (rawFleet || []).map((b) => b.id).filter(Boolean);
  const busOwners = allIds.length
    ? unwrap(await db().from('buses').select('id, vendor_id, operator_id').in('id', allIds))
    : [];
  const ownerMap = new Map(busOwners.map((x) => [x.id, x]));
  const fleet = (rawFleet || []).map((b) => {
    const o = ownerMap.get(b.id);
    return {
      ...b,
      vendor_id: b.vendor_id || o?.vendor_id || null,
      operator_id: b.operator_id || o?.operator_id || null,
    };
  });

  // Detect live traffic delays on running buses so Alerts match the Live Map 100%.
  const liveDelayByBus = new Map();
  for (const b of fleet) {
    if (!b.current_trip) continue;
    const d = simulatedTrafficDelay(b.current_trip, simNow);
    if (d) liveDelayByBus.set(b.id, d);
  }

  const active = fleet.filter((b) =>
    ['ACCIDENT', 'BREAKDOWN', 'IN_TRAFFIC'].includes(b.condition)
    || ['ACCIDENT', 'BREAKDOWN', 'IN_TRAFFIC'].includes(b.state)
    || liveDelayByBus.has(b.id));
  if (!active.length) return { incidents: [], criticalCount: 0, trafficCount: 0 };

  // Load vendor names for admin view.
  const vendorIds = [...new Set(active.map((b) => b.vendor_id).filter(Boolean))];
  const vendorRows = vendorIds.length
    ? unwrap(await db().from('vendors').select('id,company_name,contact_phone').in('id', vendorIds))
    : [];
  const vendorMap = new Map(vendorRows.map((v) => [v.id, v]));

  // Find candidate replacement buses (same vendor, ACTIVE, NORMAL condition).
  // Use the simulated clock (simNow) and active trip dates so trips on future sim days are never missed!
  const poolBuses = fleet.filter((b) => b.status === 'ACTIVE' && b.condition === 'NORMAL');
  const poolIds = poolBuses.map((b) => b.id);
  let minStart = simNow - 24 * 3600000;
  let maxEnd = simNow + 72 * 3600000;
  for (const b of active) {
    const t = b.current_trip || b.next_trip;
    if (!t?.departure_at) continue;
    const ds = Date.parse(t.departure_at);
    const de = Date.parse(t.arrival_at || '') || (ds + 12 * 3600000);
    if (ds - 2 * 3600000 < minStart) minStart = ds - 2 * 3600000;
    if (de + 2 * 3600000 > maxEnd) maxEnd = de + 2 * 3600000;
  }
  const nowIso = new Date(minStart).toISOString();
  const futureIso = new Date(maxEnd).toISOString();
  const poolTrips = poolIds.length
    ? unwrap(await db().from('trips')
        .select('id,bus_id,departure_at,arrival_at,dep_delay_min,traffic_delay_min,status,routes(start_point,end_point)')
        .in('bus_id', poolIds)
        .neq('status', 'CANCELLED')
        .gte('arrival_at', nowIso)
        .lte('departure_at', futureIso))
    : [];

  const tripsByBus = new Map();
  for (const t of poolTrips) {
    const rt = one(t.routes);
    if (!tripsByBus.has(t.bus_id)) tripsByBus.set(t.bus_id, []);
    tripsByBus.get(t.bus_id).push({
      id: t.id,
      start: new Date(t.departure_at).getTime() + Number(t.dep_delay_min || 0) * 60000,
      end: new Date(t.arrival_at).getTime() + (Number(t.dep_delay_min || 0) + Number(t.traffic_delay_min || 0)) * 60000,
      origin: rt?.start_point || null,
      destination: rt?.end_point || null,
      departure_at: t.departure_at,
      arrival_at: t.arrival_at,
    });
  }

  const incidents = active.map((b) => {
    const manual = ['ACCIDENT', 'BREAKDOWN', 'IN_TRAFFIC'].includes(b.condition) ? b.condition : (['ACCIDENT', 'BREAKDOWN', 'IN_TRAFFIC'].includes(b.state) ? b.state : null);
    const liveDelay = liveDelayByBus.get(b.id) || null;
    const kind = manual || 'IN_TRAFFIC';
    const proto = PROTOCOLS[kind] || PROTOCOLS.IN_TRAFFIC;
    const affectedTrip = b.current_trip || b.next_trip || null;
    const vendor = vendorMap.get(b.vendor_id);

    const dbDelayMin = Number(affectedTrip?.dep_delay_min || 0) + Number(affectedTrip?.traffic_delay_min || 0);
    const affectedDelayMin = Math.max(dbDelayMin, liveDelay?.delayMin || 0);

    let replacements = [];
    let dispatchRecommendation = null;
    if (affectedTrip) {
      const aStart = new Date(affectedTrip.departure_at).getTime() + Number(affectedTrip.dep_delay_min || 0) * 60000;
      const aEnd = new Date(affectedTrip.arrival_at || (aStart + 6 * 3600000)).getTime() + (Number(affectedTrip.dep_delay_min || 0) + Number(affectedTrip.traffic_delay_min || 0)) * 60000;
      const candidates = poolBuses
        .filter((cand) =>
          cand.id !== b.id
          && Boolean(b.vendor_id)
          && cand.vendor_id === b.vendor_id
          && cand.bus_type === b.bus_type)
        .map((cand) => {
          const busy = tripsByBus.get(cand.id) || [];
          const hasDirectOverlap = busy.some((w) => overlaps(w.start, w.end, aStart, aEnd));
          // Nearest upcoming trip of the candidate after `simNow`.
          const futureOwn = busy
            .filter((w) => w.start >= Math.max(simNow, aStart) - 60000)
            .sort((x, y) => x.start - y.start)[0] || null;
          const parkedLocation = cand.parked?.city || cand.current_trip?.destination || futureOwn?.origin || cand.next_trip?.origin || affectedTrip?.origin || 'Dhaka';
          const term = resolveTerminal(parkedLocation, futureOwn?.destination || cand.next_trip?.destination || '');
          const parkedTerminal = cand.current_trip
            ? `Running: ${cand.current_trip.origin} → ${cand.current_trip.destination}`
            : (cand.parked?.location || term?.name || `${parkedLocation} Bus Terminal`);
          return {
            ...cand,
            parkedLocation,
            parkedTerminal,
            lastCity: cand.next_trip?.origin || cand.current_trip?.destination || null,
            hasDirectOverlap,
            nextTrip: futureOwn ? {
              origin: futureOwn.origin,
              destination: futureOwn.destination,
              departure_at: futureOwn.departure_at,
            } : (cand.next_trip || null),
          };
        });
      const plan = rankStandbyFleet({
        candidates,
        affectedTrip,
        affectedDelayMin,
        nowMs: simNow,
        isCritical: proto.severity === 'CRITICAL',
      });
      replacements = plan.evaluated;
      dispatchRecommendation = plan.recommendation;
    } else {
      replacements = poolBuses
        .filter((cand) =>
          cand.id !== b.id
          && Boolean(b.vendor_id)
          && cand.vendor_id === b.vendor_id
          && cand.bus_type === b.bus_type
          && !cand.current_trip)
        .slice(0, 6)
        .map((cand) => ({
          id: cand.id,
          code: cand.code,
          name: cand.name,
          regNo: cand.reg_no,
          busType: cand.bus_type,
          verdict: 'RECOMMENDED',
          canSwap: true,
          reason: 'Idle bus available for immediate assignment.',
        }));
    }

    const recovery = calculateDelayRecovery({ delayMin: affectedDelayMin, breakMin: 60 });
    const note = b.condition_note || (liveDelay && !manual ? `Slowed by highway traffic (${liveDelay.speedKmh} km/h on Live Map). Estimated ${liveDelay.delayMin} min late.` : '');

    return {
      id: `${b.id}-${kind}-${affectedTrip?.id || 'parked'}`,
      busId: b.id,
      busCode: b.code,
      busName: b.name,
      regNo: b.reg_no,
      busType: b.bus_type,
      vendorId: b.vendor_id,
      vendorName: vendor?.company_name || b.operator || 'Operator',
      vendorPhone: vendor?.contact_phone || null,
      kind,
      severity: proto.severity,
      label: !manual && liveDelay ? 'Heavy traffic (Live Map)' : proto.label,
      steps: proto.steps,
      note,
      updatedAt: b.condition_updated_at || new Date().toISOString(),
      currentTrip: b.current_trip || null,
      nextTrip: b.next_trip || null,
      affectedTripId: affectedTrip?.id || null,
      delayMin: affectedDelayMin,
      scheduledArrivalAt: liveDelay?.scheduledArrivalIso || affectedTrip?.arrival_at || null,
      estimatedArrivalAt: liveDelay?.etaIso || affectedTrip?.arrival_at || null,
      speedKmh: liveDelay?.speedKmh ?? null,
      simulatedTraffic: Boolean(!manual && liveDelay),
      recovery,
      dispatchRecommendation,
      replacements,
    };
  }).sort((a, b) => {
    const rank = { CRITICAL: 0, WARNING: 1 };
    return (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9) || new Date(b.updatedAt) - new Date(a.updatedAt);
  });

  return {
    incidents,
    criticalCount: incidents.filter((i) => i.severity === 'CRITICAL').length,
    trafficCount: incidents.filter((i) => i.severity === 'WARNING').length,
  };
}

// Reassign an affected trip to a healthy standby bus of the same vendor and log an audit record.
export async function swapTripBus({ actorId, vendorId = null, tripId, newBusId, markOldOffDuty = false }) {
  const trip = unwrap(await db().from('trips')
    .select('id,bus_id,vendor_id,departure_at,arrival_at,dep_delay_min,traffic_delay_min,status,routes(start_point,end_point)')
    .eq('id', tripId)
    .maybeSingle());
  if (!trip) throw new HttpError(404, 'Trip not found');
  if (vendorId && trip.vendor_id !== vendorId) throw new HttpError(403, 'You can only reassign your own trips');
  if (['CANCELLED', 'COMPLETED'].includes(trip.status)) {
    throw new HttpError(409, 'This trip has already finished or been cancelled');
  }
  if (trip.bus_id === newBusId) throw new HttpError(400, 'Choose a different standby bus');

  const newBus = unwrap(await db().from('buses')
    .select('id,code,name,reg_no,vendor_id,status,condition')
    .eq('id', newBusId)
    .eq('vendor_id', trip.vendor_id)
    .maybeSingle());
  if (!newBus || newBus.status !== 'ACTIVE' || newBus.condition !== 'NORMAL') {
    throw new HttpError(409, 'Standby bus must be active and in normal condition');
  }

  const tStart = new Date(trip.departure_at).getTime() + Number(trip.dep_delay_min || 0) * 60000;
  const tEnd = new Date(trip.arrival_at).getTime() + (Number(trip.dep_delay_min || 0) + Number(trip.traffic_delay_min || 0)) * 60000;
  const clashes = unwrap(await db().from('trips')
    .select('id,departure_at,arrival_at,dep_delay_min,traffic_delay_min')
    .eq('bus_id', newBusId)
    .neq('id', tripId)
    .neq('status', 'CANCELLED'));
  const hasClash = clashes.some((c) => {
    const cs = new Date(c.departure_at).getTime() + Number(c.dep_delay_min || 0) * 60000;
    const ce = new Date(c.arrival_at).getTime() + (Number(c.dep_delay_min || 0) + Number(c.traffic_delay_min || 0)) * 60000;
    return overlaps(cs, ce, tStart, tEnd);
  });
  if (hasClash) throw new HttpError(409, `${newBus.name} already has another trip during this time`);

  const oldBusId = trip.bus_id;
  unwrap(await db().from('trips').update({ bus_id: newBusId }).eq('id', tripId));

  // If the damaged bus is now free of running trips and caller requested Off duty, mark it safely.
  if (markOldOffDuty) {
    try {
      await db().rpc('bk_set_bus_state', {
        p_actor: actorId,
        p_vendor: trip.vendor_id,
        p_bus: oldBusId,
        p_status: 'OFF_DUTY',
        p_condition: null,
        p_note: `Swapped trip to ${newBus.name} (${newBus.reg_no}).`,
        p_delay: null,
      });
    } catch {
      // Leave condition unchanged if old bus still has future trips attached.
    }
  }

  const oldBus = unwrap(await db().from('buses')
    .select('id,code,name,reg_no')
    .eq('id', oldBusId)
    .maybeSingle());
  const rt = one(trip.routes);
  unwrap(await db().from('audit_logs').insert({
    actor_id: actorId,
    action: 'INCIDENT_BUS_SWAPPED',
    entity: 'trip',
    entity_id: tripId,
    details: {
      vendor_id: trip.vendor_id,
      route: rt ? `${rt.start_point} → ${rt.end_point}` : null,
      origin: rt?.start_point || null,
      destination: rt?.end_point || null,
      departure_at: trip.departure_at,
      scope: 'SINGLE_TRIP',
      old_bus_id: oldBusId,
      old_bus_code: oldBus?.code || null,
      old_bus_name: oldBus?.name || null,
      old_bus_reg: oldBus?.reg_no || null,
      new_bus_id: newBusId,
      new_bus_code: newBus.code,
      new_bus_name: newBus.name,
      new_bus_reg: newBus.reg_no,
    },
  }));

  return { ok: true, tripId, newBus: { id: newBus.id, name: newBus.name, code: newBus.code, regNo: newBus.reg_no } };
}

// Absorb trip delay using the bus's scheduled turnaround break (capped at available breakMin).
// Excess delay beyond the break remains on the trip and is NEVER silently wiped.
export async function absorbTripDelayWithBreak({ actorId, vendorId = null, tripId, breakMin = 60 }) {
  const [trip, sim] = await Promise.all([
    db().from('trips')
      .select('id,bus_id,vendor_id,departure_at,arrival_at,dep_delay_min,traffic_delay_min,status,routes(start_point,end_point)')
      .eq('id', tripId)
      .maybeSingle()
      .then(unwrap),
    db().from('sim_clock').select('speed, real_anchor, sim_anchor').maybeSingle().then(unwrap).catch(() => null),
  ]);
  if (!trip) throw new HttpError(404, 'Trip not found');
  if (vendorId && trip.vendor_id !== vendorId) throw new HttpError(403, 'You can only adjust your own trips');
  if (['CANCELLED', 'COMPLETED'].includes(trip.status)) {
    throw new HttpError(409, 'This trip has already finished or been cancelled');
  }

  const rt = one(trip.routes);
  const brk = Math.min(180, Math.max(10, Math.round(Number(breakMin) || 60)));
  const depDelay = Math.max(0, Number(trip.dep_delay_min || 0));
  const trafficDelay = Math.max(0, Number(trip.traffic_delay_min || 0));
  let totalDelay = depDelay + trafficDelay;
  let fromSimulated = false;

  if (totalDelay <= 0 && rt?.start_point && rt?.end_point) {
    const simDelay = simulatedTrafficDelay({
      origin: rt.start_point,
      destination: rt.end_point,
      departure_at: trip.departure_at,
      arrival_at: trip.arrival_at,
    }, simNowFromClock(sim));
    if (simDelay?.delayMin > 0) {
      totalDelay = simDelay.delayMin;
      fromSimulated = true;
    }
  }
  if (totalDelay <= 0) throw new HttpError(409, 'This trip has no delay to recover');

  const rec = calculateDelayRecovery({ delayMin: totalDelay, breakMin: brk });
  if (rec.absorbedMin <= 0) throw new HttpError(400, 'No break minutes available to absorb delay');

  let patch;
  if (fromSimulated) {
    patch = {
      traffic_delay_min: rec.remainingDelayMin,
      delay_cause: rec.remainingDelayMin > 0 ? 'TRAFFIC' : null,
    };
  } else {
    let leftToCut = rec.absorbedMin;
    const cutDep = Math.min(depDelay, leftToCut);
    leftToCut -= cutDep;
    const cutTraffic = Math.min(trafficDelay, leftToCut);
    const nextDepDelay = depDelay - cutDep;
    const nextTrafficDelay = trafficDelay - cutTraffic;
    patch = {
      dep_delay_min: nextDepDelay,
      traffic_delay_min: nextTrafficDelay,
      ...(nextDepDelay + nextTrafficDelay === 0 ? { delay_cause: null } : {}),
    };
  }

  unwrap(await db().from('trips').update(patch).eq('id', tripId));

  unwrap(await db().from('audit_logs').insert({
    actor_id: actorId,
    action: 'DELAY_BREAK_ABSORBED',
    entity: 'trip',
    entity_id: tripId,
    details: {
      route: rt ? `${rt.start_point} → ${rt.end_point}` : null,
      break_min: brk,
      previous_delay_min: totalDelay,
      absorbed_min: rec.absorbedMin,
      remaining_delay_min: rec.remainingDelayMin,
      remaining_break_min: rec.remainingBreakMin,
    },
  }));

  return { ok: true, tripId, ...rec };
}
