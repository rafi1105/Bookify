// ML-inspired Delay & Route Timing Analytics Engine for Bookify Operators and Admins.
// Combines real recorded trip delays (delay_min, traffic_delay_min) with Bookify's unified
// spatio-temporal highway traffic simulation (forecastTrafficAt) to compute:
//   - Weighted Moving Average (WMA) & Z-score delay anomaly risk per bus
//   - Recurring traffic impact & actual vs. scheduled average duration per route
//   - Actionable timetable recommendations (increase duration, reduce break, reschedule peak window)
import { forecastTrafficAt, estimateRouteKm, TRAFFIC_WINDOWS } from './trafficAdvisor.js';
import { dhakaToday, dhakaHour } from './format.js';

const round5 = (n) => Math.max(0, Math.round(Number(n || 0) / 5) * 5);

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr, avg) {
  if (arr.length < 2) return 0;
  const v = arr.reduce((s, x) => s + (x - avg) ** 2, 0) / arr.length;
  return Math.sqrt(v);
}

// Weighted moving average giving more weight to the most recent observations.
function weightedAvg(arr) {
  if (!arr.length) return 0;
  let wSum = 0;
  let val = 0;
  arr.forEach((x, i) => {
    const w = i + 1;
    val += x * w;
    wSum += w;
  });
  return val / wSum;
}

export function buildDelayAnalytics({ trips = [], buses = [], vendors = [], date = dhakaToday() }) {
  const busById = new Map(buses.map((b) => [b.id, b]));
  const vendorById = new Map(vendors.map((v) => [v.id, v]));

  // Cache simulated forecast per route + sample hour so we don't recompute identically.
  const simCache = new Map();
  function simDelayFor(origin, destination, durationMin, hour) {
    const key = `${origin}|${destination}|${hour}`;
    if (simCache.has(key)) return simCache.get(key);
    const hh = String(Math.max(0, Math.min(23, Math.round(hour ?? 12)))).padStart(2, '0');
    const fx = forecastTrafficAt({
      origin,
      destination,
      departureAt: `${date}T${hh}:00:00+06:00`,
      durationMin: Math.max(30, durationMin || 300),
      lengthKm: estimateRouteKm(origin, destination),
    });
    simCache.set(key, fx);
    return fx;
  }

  const busMap = new Map();
  const routeMap = new Map();
  const windowDelayTotals = new Map(TRAFFIC_WINDOWS.map((w) => [w.id, { ...w, sum: 0, count: 0 }]));

  let totalTrips = 0;
  let totalLateTrips = 0;
  const allDelays = [];

  for (const t of trips) {
    if (!t || t.status === 'CANCELLED') continue;
    const origin = t.origin;
    const destination = t.destination;
    if (!origin || !destination) continue;

    const depMs = Date.parse(t.departure_at);
    const arrMs = Date.parse(t.arrival_at);
    const schedDurMin = Number.isFinite(depMs) && Number.isFinite(arrMs) && arrMs > depMs
      ? Math.round((arrMs - depMs) / 60000)
      : 300;
    const hour = Number.isFinite(depMs) ? dhakaHour(t.departure_at) : 12;

    const recordedDelay = Math.max(0, Number(t.delay_min || 0) + Number(t.traffic_delay_min || 0));
    const sim = simDelayFor(origin, destination, schedDurMin, hour);
    const effectiveDelay = Math.max(recordedDelay, sim.delayMin);
    const isLate = effectiveDelay >= 15;

    totalTrips += 1;
    if (isLate) totalLateTrips += 1;
    allDelays.push(effectiveDelay);

    // Track departure-window delay pattern
    const win = hour < 6 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    const wAcc = windowDelayTotals.get(win);
    if (wAcc) { wAcc.sum += effectiveDelay; wAcc.count += 1; }

    // Per-bus aggregation
    const bus = busById.get(t.bus_id);
    const busKey = t.bus_id || `unknown-${t.id}`;
    const bAcc = busMap.get(busKey) || {
      busId: t.bus_id,
      code: bus?.code || t.bus_code || 'BUS',
      name: bus?.name || bus?.model_no || t.bus_name || 'Coach',
      regNo: bus?.reg_no || '',
      busType: bus?.bus_type || '',
      vendorId: bus?.vendor_id || t.vendor_id || null,
      vendorName: vendorById.get(bus?.vendor_id || t.vendor_id)?.name || t.vendor_name || '',
      trips: 0,
      lateTrips: 0,
      delays: [],
      recordedDelays: [],
      schedDurations: [],
      routes: new Map(),
      worstWindow: null,
      windowHits: new Map(),
    };
    bAcc.trips += 1;
    if (isLate) bAcc.lateTrips += 1;
    bAcc.delays.push(effectiveDelay);
    bAcc.recordedDelays.push(recordedDelay);
    bAcc.schedDurations.push(schedDurMin);
    const rName = `${origin} → ${destination}`;
    const prevR = bAcc.routes.get(rName) || { sum: 0, count: 0 };
    prevR.sum += effectiveDelay; prevR.count += 1;
    bAcc.routes.set(rName, prevR);
    const prevW = bAcc.windowHits.get(win) || { sum: 0, count: 0 };
    prevW.sum += effectiveDelay; prevW.count += 1;
    bAcc.windowHits.set(win, prevW);
    busMap.set(busKey, bAcc);

    // Per-route aggregation
    const routeKey = `${origin}|${destination}`.toLowerCase();
    const rAcc = routeMap.get(routeKey) || {
      key: routeKey,
      routeName: rName,
      origin,
      destination,
      distanceKm: estimateRouteKm(origin, destination),
      trips: 0,
      lateTrips: 0,
      heavyTrafficTrips: 0,
      delays: [],
      schedDurations: [],
      operators: new Set(),
      windowHits: new Map(),
    };
    rAcc.trips += 1;
    if (isLate) rAcc.lateTrips += 1;
    if (sim.level === 'heavy' || effectiveDelay >= 45) rAcc.heavyTrafficTrips += 1;
    rAcc.delays.push(effectiveDelay);
    rAcc.schedDurations.push(schedDurMin);
    const vName = vendorById.get(bus?.vendor_id || t.vendor_id)?.name || t.vendor_name;
    if (vName) rAcc.operators.add(vName);
    const rW = rAcc.windowHits.get(win) || { sum: 0, count: 0 };
    rW.sum += effectiveDelay; rW.count += 1;
    rAcc.windowHits.set(win, rW);
    routeMap.set(routeKey, rAcc);
  }

  const globalAvg = mean(allDelays);
  const globalStd = stdDev(allDelays, globalAvg);

  const labelForWindow = (id) => TRAFFIC_WINDOWS.find((w) => w.id === id)?.short || id || '—';

  const busScorecards = [...busMap.values()].map((b) => {
    const avgDelay = Math.round(mean(b.delays));
    const trendDelay = Math.round(weightedAvg(b.delays));
    const maxDelay = Math.round(Math.max(0, ...b.delays));
    const latePct = b.trips ? Math.round((b.lateTrips / b.trips) * 100) : 0;
    const zScore = globalStd > 0 ? Number(((avgDelay - globalAvg) / globalStd).toFixed(2)) : 0;
    const avgSched = Math.round(mean(b.schedDurations));
    const extraBufferMin = round5(Math.max(0, trendDelay));

    let worstRoute = '—';
    let worstRouteAvg = -1;
    for (const [name, stat] of b.routes) {
      const a = stat.sum / stat.count;
      if (a > worstRouteAvg) { worstRouteAvg = a; worstRoute = name; }
    }

    let worstWin = null;
    let worstWinAvg = -1;
    for (const [id, stat] of b.windowHits) {
      const a = stat.sum / stat.count;
      if (a > worstWinAvg) { worstWinAvg = a; worstWin = id; }
    }

    const risk = avgDelay >= 45 || zScore >= 1.1 ? 'HIGH' : avgDelay >= 20 || zScore >= 0.35 ? 'MODERATE' : 'LOW';

    let recommendation = 'On track — keep current schedule and turnaround break.';
    let actionType = 'KEEP';
    if (avgDelay >= 60) {
      recommendation = `Chronic heavy delay (~${avgDelay}m avg on ${worstRoute}). Increase scheduled duration by +${extraBufferMin}m and keep a standby bus ready.`;
      actionType = 'INCREASE_DURATION_AND_STANDBY';
    } else if (avgDelay >= 30) {
      recommendation = `Frequent delay on ${worstRoute} (${labelForWindow(worstWin)}). Add +${extraBufferMin}m to timetable duration or tighten turnaround break by ${Math.min(30, round5(avgDelay / 2))}m.`;
      actionType = 'ADJUST_TIMETABLE';
    } else if (avgDelay >= 15) {
      recommendation = `Minor recurring delay (~${avgDelay}m). Consider shifting ${labelForWindow(worstWin)} departures slightly earlier or absorbing with a 15–20m break buffer.`;
      actionType = 'BREAK_BUFFER';
    }

    return {
      busId: b.busId,
      code: b.code,
      name: b.name,
      regNo: b.regNo,
      busType: b.busType,
      vendorId: b.vendorId,
      vendorName: b.vendorName,
      trips: b.trips,
      lateTrips: b.lateTrips,
      latePct,
      avgDelayMin: avgDelay,
      trendDelayMin: trendDelay,
      maxDelayMin: maxDelay,
      zScore,
      risk,
      avgScheduledMin: avgSched,
      recommendedDurationMin: avgSched + extraBufferMin,
      extraBufferMin,
      worstRoute,
      worstWindow: labelForWindow(worstWin),
      actionType,
      recommendation,
    };
  }).sort((a, b) => b.avgDelayMin - a.avgDelayMin || b.latePct - a.latePct);

  const routeInsights = [...routeMap.values()].map((r) => {
    const avgSched = Math.round(mean(r.schedDurations));
    const avgDelay = Math.round(mean(r.delays));
    const maxDelay = Math.round(Math.max(0, ...r.delays));
    const latePct = r.trips ? Math.round((r.lateTrips / r.trips) * 100) : 0;
    const trafficPct = r.trips ? Math.round((r.heavyTrafficTrips / r.trips) * 100) : 0;
    const recommendedDurationMin = avgSched + round5(Math.max(0, avgDelay));

    let worstWin = null;
    let worstWinAvg = -1;
    let bestWin = null;
    let bestWinAvg = Infinity;
    for (const [id, stat] of r.windowHits) {
      const a = stat.sum / stat.count;
      if (a > worstWinAvg) { worstWinAvg = a; worstWin = id; }
      if (a < bestWinAvg) { bestWinAvg = a; bestWin = id; }
    }

    return {
      key: r.key,
      routeName: r.routeName,
      origin: r.origin,
      destination: r.destination,
      distanceKm: r.distanceKm,
      trips: r.trips,
      lateTrips: r.lateTrips,
      latePct,
      trafficPct,
      avgScheduledMin: avgSched,
      actualAvgMin: avgSched + avgDelay,
      avgDelayMin: avgDelay,
      maxDelayMin: maxDelay,
      recommendedDurationMin,
      extraNeededMin: Math.max(0, recommendedDurationMin - avgSched),
      operatorCount: r.operators.size,
      operators: [...r.operators],
      worstWindow: labelForWindow(worstWin),
      bestWindow: labelForWindow(bestWin),
    };
  }).sort((a, b) => b.avgDelayMin - a.avgDelayMin || b.trafficPct - a.trafficPct);

  const windowStats = [...windowDelayTotals.values()].map((w) => ({
    id: w.id,
    label: w.label,
    short: w.short,
    trips: w.count,
    avgDelayMin: w.count ? Math.round(w.sum / w.count) : 0,
  }));

  const highRiskCount = busScorecards.filter((b) => b.risk === 'HIGH').length;
  const avgExtraNeeded = routeInsights.length
    ? Math.round(mean(routeInsights.map((r) => r.extraNeededMin)))
    : 0;

  return {
    method: 'Weighted Moving Average + Z-Score Risk Scoring + Unified Traffic Simulation',
    summary: {
      totalTrips,
      lateTrips: totalLateTrips,
      onTimeRate: totalTrips ? Math.round(((totalTrips - totalLateTrips) / totalTrips) * 100) : 100,
      avgDelayMin: Math.round(globalAvg),
      highRiskBuses: highRiskCount,
      avgExtraNeededMin: avgExtraNeeded,
      routesAnalyzed: routeInsights.length,
    },
    windowStats,
    busScorecards,
    routeInsights,
  };
}
