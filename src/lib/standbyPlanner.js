// Real-world fleet dispatch & standby bus feasibility planner.
// Evaluates whether a candidate bus can logically replace a delayed/incident trip without
// missing its own next scheduled trip or wasting more time repositioning than the delay itself.
//
// Constraints modeled:
//   1. Deadhead repositioning distance & time: candidate location → affected trip origin
//   2. Passenger onboarding / turnaround prep: +30 min at origin
//   3. Rescue trip duration: origin → destination
//   4. Return deadhead to candidate's next trip origin (if it has one)
//   5. Highway traffic safety buffer: +120 min (2 hours) when returning for own trip
import { haversineKm } from './map/geo.js';
import { lookupPlace } from './map/places.js';
import { resolveTerminal } from './map/terminals.js';

const ROAD_FACTOR = 1.25;
const AVG_REPOSITION_KMH = 48; // realistic Bangladesh intercity deadhead speed
const ONBOARDING_MIN = 30;
const TRAFFIC_BUFFER_MIN = 120; // 2-hour realistic road buffer for return legs

function roadMetrics(fromCity, toCity) {
  if (!fromCity || !toCity) return { km: 0, min: 0 };
  const aKey = String(fromCity).trim().toLowerCase();
  const bKey = String(toCity).trim().toLowerCase();
  if (aKey === bKey) return { km: 0, min: 0 };
  const a = lookupPlace(fromCity);
  const b = lookupPlace(toCity);
  if (!a || !b) return { km: 0, min: 0 };
  const km = Math.max(1, Math.round(haversineKm(a, b) * ROAD_FACTOR));
  const min = Math.round((km / AVG_REPOSITION_KMH) * 60);
  return { km, min };
}

function fmtDur(min) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (!h) return `${rem}m`;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

// Evaluate one candidate same-class bus against an affected trip.
export function evaluateStandbyCandidate({
  candidate,
  affectedTrip,
  affectedDelayMin = 0,
  nowMs = Date.now(),
  candidateNextTrip = null,
}) {
  const origin = affectedTrip?.origin || '';
  const destination = affectedTrip?.destination || '';
  const depMs = affectedTrip?.departure_at ? Date.parse(affectedTrip.departure_at) : nowMs;
  const arrMs = affectedTrip?.arrival_at ? Date.parse(affectedTrip.arrival_at) : depMs + 5 * 3600000;
  const tripDurationMin = Math.max(60, Math.round((arrMs - depMs) / 60000));

  // Best-known current location of the candidate bus.
  const currentLocation = candidate.parkedLocation
    || candidate.lastCity
    || candidateNextTrip?.origin
    || origin;

  // 1. Deadhead reposition from candidate location → affected trip origin.
  const deadhead = roadMetrics(currentLocation, origin);
  const sameCity = deadhead.km === 0;
  const onboardingMin = ONBOARDING_MIN;
  const etaToTakeoverMin = deadhead.min + onboardingMin;

  // 2. Earliest start of the rescue trip and when it reaches destination.
  const startBaseMs = Math.max(nowMs, depMs);
  const rescueEndMs = startBaseMs + (deadhead.min + onboardingMin + tripDurationMin) * 60000;

  // 3. Return deadhead + traffic buffer before candidate's own next trip (if any).
  let returnLeg = { km: 0, min: 0 };
  let totalRequiredMin = deadhead.min + onboardingMin + tripDurationMin;
  let slackMin = null;
  let nextTripInMin = null;
  let missesOwnTrip = false;

  if (candidateNextTrip?.departure_at) {
    const nextDepMs = Date.parse(candidateNextTrip.departure_at);
    const nextOrigin = candidateNextTrip.origin || destination;
    returnLeg = roadMetrics(destination, nextOrigin);
    totalRequiredMin += returnLeg.min + TRAFFIC_BUFFER_MIN;
    nextTripInMin = Math.round((nextDepMs - startBaseMs) / 60000);
    const returnReadyMs = rescueEndMs + (returnLeg.min + TRAFFIC_BUFFER_MIN) * 60000;
    slackMin = Math.round((nextDepMs - returnReadyMs) / 60000);
    missesOwnTrip = slackMin < 0;
  }

  // 4. Compare repositioning time against simply waiting for the delayed bus.
  const slowerThanDelay = affectedDelayMin > 0 && etaToTakeoverMin >= affectedDelayMin;
  const longDeadhead = deadhead.min > 120;

  // 5. Verdict & human-readable reason.
  let verdict = 'RECOMMENDED';
  const reasons = [];

  if (candidate.hasDirectOverlap) {
    verdict = 'CONFLICT';
    reasons.push('Already assigned to another trip during this exact time window.');
  } else if (missesOwnTrip) {
    verdict = 'CONFLICT';
    reasons.push(
      `Would miss its own ${candidateNextTrip.origin} → ${candidateNextTrip.destination} trip by ${fmtDur(Math.abs(slackMin))} (needs ${fmtDur(totalRequiredMin)} incl. 2h traffic buffer, only ${fmtDur(Math.max(0, nextTripInMin))} available).`
    );
  } else if (slowerThanDelay) {
    verdict = 'CONFLICT';
    reasons.push(
      `Repositioning from ${currentLocation} (${fmtDur(deadhead.min)} + 30m onboarding = ${fmtDur(etaToTakeoverMin)}) takes longer than the current ${fmtDur(affectedDelayMin)} delay.`
    );
  } else if (longDeadhead || (slackMin !== null && slackMin < 60)) {
    verdict = 'TIGHT_BUFFER';
    if (longDeadhead) {
      reasons.push(`Long empty reposition from ${currentLocation} to ${origin} (~${deadhead.km} km · ${fmtDur(deadhead.min)}).`);
    }
    if (slackMin !== null && slackMin < 60) {
      reasons.push(`Tight return buffer (${fmtDur(slackMin)} left before its own ${candidateNextTrip.origin} → ${candidateNextTrip.destination} trip).`);
    }
  } else {
    if (sameCity) {
      reasons.push(`Already positioned at ${currentLocation} — ready to board in ~${onboardingMin}m.`);
    } else {
      reasons.push(`Short reposition from ${currentLocation} (${deadhead.km} km · ${fmtDur(deadhead.min)} + 30m onboarding).`);
    }
    if (slackMin !== null) {
      reasons.push(`Returns before its own trip with ${fmtDur(slackMin)} safety margin (after 2h traffic buffer).`);
    } else {
      reasons.push('No upcoming trip conflict — fully available.');
    }
  }

  // Score (higher = better dispatch choice).
  const verdictBonus = verdict === 'RECOMMENDED' ? 200 : verdict === 'TIGHT_BUFFER' ? 80 : 0;
  const score = verdictBonus - deadhead.min - returnLeg.min * 0.5 + (slackMin === null ? 60 : Math.min(60, Math.max(-120, slackMin * 0.5)));

  return {
    id: candidate.id,
    code: candidate.code,
    name: candidate.name,
    regNo: candidate.reg_no || candidate.regNo,
    busType: candidate.bus_type || candidate.busType,
    currentLocation,
    parkedTerminal: (candidate.parkedTerminal && candidate.parkedTerminal !== 'Unknown terminal')
      ? candidate.parkedTerminal
      : (resolveTerminal(currentLocation)?.name || `${currentLocation} Bus Terminal`),
    sameCity,
    deadheadKm: deadhead.km,
    deadheadMin: deadhead.min,
    onboardingMin,
    etaToTakeoverMin,
    tripDurationMin,
    returnDeadheadKm: returnLeg.km,
    returnDeadheadMin: returnLeg.min,
    trafficBufferMin: candidateNextTrip ? TRAFFIC_BUFFER_MIN : 0,
    totalRequiredMin,
    nextTrip: candidateNextTrip ? {
      origin: candidateNextTrip.origin,
      destination: candidateNextTrip.destination,
      departureAt: candidateNextTrip.departure_at,
      inMin: nextTripInMin,
    } : null,
    slackMin,
    verdict, // 'RECOMMENDED' | 'TIGHT_BUFFER' | 'CONFLICT'
    canSwap: !candidate.hasDirectOverlap && verdict !== 'CONFLICT',
    reason: reasons.join(' '),
    score: Math.round(score),
  };
}

// Rank all same-class candidate buses and generate a top-level decision suggestion for the vendor.
export function rankStandbyFleet({ candidates = [], affectedTrip, affectedDelayMin = 0, nowMs = Date.now(), isCritical = false }) {
  const evaluated = candidates
    .map((c) => evaluateStandbyCandidate({
      candidate: c,
      affectedTrip,
      affectedDelayMin,
      nowMs,
      candidateNextTrip: c.nextTrip || null,
    }))
    .sort((a, b) => b.score - a.score);

  const recommended = evaluated.filter((c) => c.verdict === 'RECOMMENDED');
  const tight = evaluated.filter((c) => c.verdict === 'TIGHT_BUFFER');

  let recommendation;
  if (recommended.length > 0) {
    const best = recommended[0];
    recommendation = {
      action: 'SWAP',
      tone: 'ok',
      title: `Recommended: Swap to ${best.name} (${best.regNo})`,
      detail: best.reason,
    };
  } else if (isCritical && tight.length > 0) {
    const best = tight[0];
    recommendation = {
      action: 'SWAP_CAUTION',
      tone: 'warn',
      title: `Caution swap: ${best.name} (${best.regNo})`,
      detail: best.reason,
    };
  } else if (affectedDelayMin > 0 && affectedDelayMin <= 120 && !isCritical) {
    recommendation = {
      action: 'KEEP_AND_ABSORB',
      tone: 'warn',
      title: 'Best decision: Keep current bus & use turnaround break',
      detail: evaluated.length
        ? 'No healthy standby bus can reach the origin faster than the current delay without risking its own schedule.'
        : 'No idle same-class standby buses are free in this window. Absorbing delay with the turnaround break avoids disrupting other trips.',
    };
  } else if (isCritical) {
    recommendation = {
      action: 'CANCEL_OR_MANUAL',
      tone: 'danger',
      title: 'No conflict-free standby bus available',
      detail: 'All same-class buses would miss their own trip or take too long to reposition. Consider cancelling for full refunds or arranging a partner coach.',
    };
  } else {
    recommendation = {
      action: 'HOLD_OR_RESCHEDULE',
      tone: 'warn',
      title: 'No ideal swap — monitor traffic or adjust next departure',
      detail: evaluated.length
        ? 'Available same-class buses either face long repositioning or tight return conflicts.'
        : 'No idle same-class buses found for this window.',
    };
  }

  return { evaluated, recommended, tight, recommendation };
}
