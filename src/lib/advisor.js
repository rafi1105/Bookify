// Heuristic + weighted-scoring AI revenue & fleet optimizer for bus operators.
// Analyses per-bus revenue, occupancy, idle time, route demand, and charter readiness
// to produce ranked, explainable recommendations with estimated BDT uplift.
import { DEFAULT_DAILY_RATE } from './charter.js';

const round100 = (n) => Math.max(0, Math.round(Number(n || 0) / 100) * 100);

export function buildVendorAdvisor({ buses = [], trips = [], bookings = [], permissions = [] }) {
  // Map confirmed seats & revenue per trip.
  const tripSales = new Map();
  for (const bk of bookings) {
    if (bk.status !== 'CONFIRMED') continue;
    const cur = tripSales.get(bk.trip_id) || { seats: 0, revenue: 0 };
    cur.seats += Number(bk.seat_count || 0);
    cur.revenue += Number(bk.total_amount || 0);
    tripSales.set(bk.trip_id, cur);
  }

  // Group route ceiling fares by permission_id.
  const permById = new Map(permissions.map((p) => [p.id, p]));

  // Aggregate per-bus and per-route stats.
  const now = Date.now();
  const busStats = new Map();
  const routeStats = new Map();

  for (const b of buses) {
    busStats.set(b.id, {
      id: b.id,
      code: b.code,
      name: b.name || b.model_no,
      regNo: b.reg_no,
      busType: b.bus_type,
      status: b.status,
      capacity: Number(b.capacity || 40),
      charterEnabled: Boolean(b.charter_enabled),
      charterRate: b.charter_rate_per_day != null ? Number(b.charter_rate_per_day) : (DEFAULT_DAILY_RATE[b.bus_type] || 18000),
      pastTrips: 0,
      upcomingTrips: 0,
      seatsOffered: 0,
      seatsSold: 0,
      revenue: 0,
      avgFare: 0,
      fareSum: 0,
      fareCount: 0,
      routeNames: new Map(),
      lastRouteId: null,
      lastRouteName: null,
    });
  }

  for (const t of trips) {
    if (t.status === 'CANCELLED') continue;
    const b = busStats.get(t.bus_id);
    const sales = tripSales.get(t.id) || { seats: 0, revenue: 0 };
    const depMs = new Date(t.departure_at).getTime();
    const isUpcoming = depMs >= now && ['SCHEDULED', 'BOARDING', 'DELAYED', 'EN_ROUTE'].includes(t.status);
    const routeName = t.route_name || `${t.origin || ''} → ${t.destination || ''}`;
    const cap = b ? b.capacity : 40;
    const fare = Number(t.fare || 0);
    const perm = t.permission_id ? permById.get(t.permission_id) : null;
    const ceiling = perm?.approved_fare ? Number(perm.approved_fare) : fare;

    if (b) {
      if (isUpcoming) {
        b.upcomingTrips += 1;
      } else {
        b.pastTrips += 1;
        b.seatsOffered += cap;
        b.seatsSold += sales.seats;
        b.revenue += sales.revenue;
      }
      if (fare > 0) { b.fareSum += fare; b.fareCount += 1; }
      b.routeNames.set(routeName, (b.routeNames.get(routeName) || 0) + 1);
      b.lastRouteId = t.route_id;
      b.lastRouteName = routeName;
    }

    const rKey = t.route_id || routeName;
    const r = routeStats.get(rKey) || {
      routeId: t.route_id,
      routeName,
      busType: b?.busType || perm?.bus_type || null,
      trips: 0,
      upcomingTrips: 0,
      seatsOffered: 0,
      seatsSold: 0,
      revenue: 0,
      avgFare: 0,
      fareSum: 0,
      fareCount: 0,
      ceilingFare: ceiling,
    };
    if (isUpcoming) {
      r.upcomingTrips += 1;
    } else {
      r.trips += 1;
      r.seatsOffered += cap;
      r.seatsSold += sales.seats;
      r.revenue += sales.revenue;
    }
    if (fare > 0) { r.fareSum += fare; r.fareCount += 1; }
    if (ceiling > r.ceilingFare) r.ceilingFare = ceiling;
    routeStats.set(rKey, r);
  }

  const busList = [...busStats.values()].map((b) => {
    const occupancy = b.seatsOffered > 0 ? b.seatsSold / b.seatsOffered : 0;
    const revPerTrip = b.pastTrips > 0 ? b.revenue / b.pastTrips : 0;
    const avgFare = b.fareCount > 0 ? b.fareSum / b.fareCount : 0;
    const primaryRoute = [...b.routeNames.entries()].sort((a, z) => z[1] - a[1])[0]?.[0] || null;
    let health = 'HEALTHY';
    if (b.status !== 'ACTIVE') health = 'OFF_DUTY';
    else if (b.upcomingTrips === 0 && b.pastTrips === 0) health = 'IDLE';
    else if (b.upcomingTrips === 0) health = 'UNSCHEDULED';
    else if (b.pastTrips >= 2 && occupancy < 0.35) health = 'LOW';
    else if (b.pastTrips >= 1 && occupancy >= 0.72) health = 'HIGH';
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      regNo: b.regNo,
      busType: b.busType,
      status: b.status,
      capacity: b.capacity,
      charterEnabled: b.charterEnabled,
      charterRate: b.charterRate,
      pastTrips: b.pastTrips,
      upcomingTrips: b.upcomingTrips,
      seatsOffered: b.seatsOffered,
      seatsSold: b.seatsSold,
      revenue: Math.round(b.revenue),
      occupancy,
      revPerTrip: Math.round(revPerTrip),
      avgFare: Math.round(avgFare),
      primaryRoute,
      health,
    };
  });

  const routeList = [...routeStats.values()].map((r) => ({
    ...r,
    occupancy: r.seatsOffered > 0 ? r.seatsSold / r.seatsOffered : 0,
    revPerTrip: r.trips > 0 ? Math.round(r.revenue / r.trips) : 0,
    avgFare: r.fareCount > 0 ? Math.round(r.fareSum / r.fareCount) : 0,
  })).sort((a, b) => b.occupancy - a.occupancy || b.revenue - a.revenue);

  const fleetRevTrips = busList.filter((b) => b.pastTrips > 0);
  const totalSeatsOffered = busList.reduce((a, b) => a + b.seatsOffered, 0);
  const totalSeatsSold = busList.reduce((a, b) => a + b.seatsSold, 0);
  const avgRevPerTrip = fleetRevTrips.length
    ? fleetRevTrips.reduce((a, b) => a + b.revenue, 0) / fleetRevTrips.reduce((a, b) => a + b.pastTrips, 0)
    : 0;
  const fleetOccupancy = totalSeatsOffered > 0 ? totalSeatsSold / totalSeatsOffered : 0;

  // Pick a sensible benchmark trip earning for idle buses when history is sparse.
  const benchmarkTripRev = avgRevPerTrip >= 1000 ? avgRevPerTrip : 14000;
  const bestRoute = routeList[0] || null;
  const recommendations = [];

  // 1. High-priority: Idle / unscheduled active buses.
  const idleBuses = busList.filter((b) => b.status === 'ACTIVE' && b.upcomingTrips === 0);
  for (const b of idleBuses.slice(0, 4)) {
    const matchingRoute = routeList.find((r) => !r.busType || r.busType === b.busType) || bestRoute;
    const estMonthly = round100(benchmarkTripRev * 8);
    recommendations.push({
      id: `idle-${b.id}`,
      priority: 'HIGH',
      category: 'IDLE_BUS',
      title: `Assign idle bus ${b.name} to a route`,
      reason: matchingRoute
        ? `${b.name} (${b.code}) has no upcoming trips. Assigning it to ${matchingRoute.routeName}${matchingRoute.occupancy > 0 ? ` (${Math.round(matchingRoute.occupancy * 100)}% filled)` : ''} can put idle capacity to work.`
        : `${b.name} (${b.code}) is parked with no upcoming trips scheduled.`,
      actionLabel: 'Assign to trip',
      href: `/operator/buses/${b.id}`,
      busId: b.id,
      estUplift: estMonthly,
    });
  }

  // 2. Low-revenue / underperforming buses (active trips but weak occupancy).
  const lowBuses = busList
    .filter((b) => b.health === 'LOW')
    .sort((a, b) => a.occupancy - b.occupancy);
  for (const b of lowBuses.slice(0, 4)) {
    const stronger = routeList.find((r) => r.routeName !== b.primaryRoute && r.occupancy >= 0.65 && (!r.busType || r.busType === b.busType));
    const estUplift = round100(Math.max(4000, b.capacity * 0.25 * (b.avgFare || 800) * Math.max(2, b.pastTrips)));
    if (stronger) {
      recommendations.push({
        id: `move-${b.id}`,
        priority: 'HIGH',
        category: 'RESCHEDULE',
        title: `Reschedule ${b.name} to ${stronger.routeName}`,
        reason: `${b.name} is only ${Math.round(b.occupancy * 100)}% filled on ${b.primaryRoute || 'its current route'} (${b.revenue.toLocaleString('en-BD')} BDT). ${stronger.routeName} averages ${Math.round(stronger.occupancy * 100)}% occupancy — shifting this coach can boost sales.`,
        actionLabel: 'Manage bus',
        href: `/operator/buses/${b.id}`,
        busId: b.id,
        estUplift,
      });
    } else {
      recommendations.push({
        id: `offer-${b.id}`,
        priority: 'MEDIUM',
        category: 'OFFER',
        title: `Launch a 10–15% fare offer on ${b.name}`,
        reason: `${b.name} is filling only ${Math.round(b.occupancy * 100)}% of seats (${b.seatsSold}/${b.seatsOffered}). Offering 10–15% below the approved ceiling puts it first in passenger search results.`,
        actionLabel: 'Adjust fare',
        href: `/operator/trips`,
        busId: b.id,
        estUplift,
      });
    }
  }

  // 3. Peak route capacity / yield optimization.
  for (const r of routeList.filter((x) => x.trips >= 2 && x.occupancy >= 0.78).slice(0, 2)) {
    if (r.ceilingFare > r.avgFare && r.avgFare > 0 && (r.ceilingFare - r.avgFare) >= 50) {
      const liftPerTrip = (r.ceilingFare - r.avgFare) * r.seatsSold / r.trips;
      recommendations.push({
        id: `yield-${r.routeId || r.routeName}`,
        priority: 'MEDIUM',
        category: 'YIELD',
        title: `Increase peak fare toward ceiling on ${r.routeName}`,
        reason: `${r.routeName} sells ${Math.round(r.occupancy * 100)}% of seats at avg ${r.avgFare} BDT, below the approved ceiling of ${r.ceilingFare} BDT.`,
        actionLabel: 'Review trips',
        href: '/operator/trips',
        estUplift: round100(liftPerTrip * 6),
      });
    } else {
      recommendations.push({
        id: `cap-${r.routeId || r.routeName}`,
        priority: 'TIP',
        category: 'CAPACITY',
        title: `Add an extra departure on ${r.routeName}`,
        reason: `${r.routeName} is running at ${Math.round(r.occupancy * 100)}% occupancy. Adding another bus on peak days can capture spillover demand.`,
        actionLabel: 'Publish trips',
        href: '/operator/trips',
        estUplift: round100(r.revPerTrip * 4),
      });
    }
  }

  // 4. Charter monetization tip for idle buses without charter enabled.
  const charterCandidates = idleBuses.filter((b) => !b.charterEnabled);
  if (charterCandidates.length > 0) {
    const sample = charterCandidates[0];
    recommendations.push({
      id: `charter-${sample.id}`,
      priority: 'TIP',
      category: 'CHARTER',
      title: `Enable vacation charter on ${charterCandidates.length} idle bus${charterCandidates.length === 1 ? '' : 'es'}`,
      reason: `Earn from group vacation trips when buses are parked. ${sample.name} could generate ~${sample.charterRate.toLocaleString('en-BD')} BDT/day on custom tours.`,
      actionLabel: 'Enable charter',
      href: `/operator/buses/${sample.id}`,
      estUplift: round100(sample.charterRate * 2),
    });
  }

  // Overall fleet health score (0–100).
  const activeCount = busList.filter((b) => b.status === 'ACTIVE').length;
  const scheduledRatio = activeCount ? (activeCount - idleBuses.length) / activeCount : 0;
  const healthScore = activeCount === 0
    ? 0
    : Math.min(100, Math.round(scheduledRatio * 55 + fleetOccupancy * 45));

  const totalPotentialUplift = recommendations.reduce((sum, r) => sum + Number(r.estUplift || 0), 0);

  return {
    summary: {
      totalBuses: busList.length,
      activeBuses: activeCount,
      idleBuses: idleBuses.length,
      lowRevenueBuses: lowBuses.length,
      fleetOccupancy,
      avgRevPerTrip: Math.round(avgRevPerTrip),
      healthScore,
      totalPotentialUplift,
    },
    buses: busList.sort((a, b) => {
      const rank = { LOW: 0, UNSCHEDULED: 1, IDLE: 2, HEALTHY: 3, HIGH: 4, OFF_DUTY: 5 };
      return (rank[a.health] ?? 9) - (rank[b.health] ?? 9) || a.revenue - b.revenue;
    }),
    routes: routeList,
    recommendations: recommendations.sort((a, b) => {
      const pr = { HIGH: 0, MEDIUM: 1, TIP: 2 };
      return (pr[a.priority] ?? 9) - (pr[b.priority] ?? 9) || (b.estUplift || 0) - (a.estUplift || 0);
    }),
  };
}
