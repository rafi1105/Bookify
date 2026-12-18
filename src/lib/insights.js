// Plain-language suggestions from analytics rows. No model: simple thresholds anyone can check.
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// rows: [{ route_name, seats_sold, seats_total, revenue, refunds }] summed per route by the caller.
export function summarise(rows) {
  const sold = rows.reduce((a, r) => a + Number(r.seats_sold), 0);
  const total = rows.reduce((a, r) => a + Number(r.seats_total), 0);
  const revenue = rows.reduce((a, r) => a + Number(r.revenue), 0);
  const refunds = rows.reduce((a, r) => a + Number(r.refunds), 0);
  return { sold, total, revenue, refunds, occupancy: total ? sold / total : 0, refundRate: revenue + refunds ? refunds / (revenue + refunds) : 0 };
}

export function byRoute(rows) {
  const map = new Map();
  for (const r of rows) {
    const cur = map.get(r.route_id) || { route_id: r.route_id, route_name: r.route_name, trips: 0, seats_sold: 0, seats_total: 0, revenue: 0, refunds: 0 };
    cur.trips += Number(r.trips); cur.seats_sold += Number(r.seats_sold); cur.seats_total += Number(r.seats_total);
    cur.revenue += Number(r.revenue); cur.refunds += Number(r.refunds);
    map.set(r.route_id, cur);
  }
  return [...map.values()].map((r) => ({ ...r, occupancy: r.seats_total ? r.seats_sold / r.seats_total : 0 })).sort((a, b) => b.revenue - a.revenue);
}

// demand: [{ dow, trips, occupancy }] for one route (see bk_demand_by_weekday).
export function demandAdvice(demand, routeName) {
  const usable = demand.filter((d) => d.trips >= 2);
  if (usable.length < 2) return [];
  const sorted = [...usable].sort((a, b) => b.occupancy - a.occupancy);
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  const out = [];
  if (best.occupancy >= 0.8) out.push(`${routeName}: ${WEEKDAYS[best.dow]} trips fill up (${Math.round(best.occupancy * 100)}% of seats). Another bus that day could earn more.`);
  if (worst.occupancy <= 0.35 && worst.dow !== best.dow) out.push(`${routeName}: ${WEEKDAYS[worst.dow]} trips are mostly empty (${Math.round(worst.occupancy * 100)}%). A discount on that day could fill seats.`);
  return out;
}
