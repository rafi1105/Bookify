import { db, unwrap } from './db.js';
import { HttpError, uuid } from './http.js';

const dhaka = (offsetDays = 0) => new Date(Date.now() + 6 * 3600e3 + offsetDays * 864e5).toISOString().slice(0, 10);

// Analytics for one vendor, or every vendor when vendorId is null. Range is the last `days` days up to today.
export async function loadAnalytics({ vendorId, days, routeId }) {
  const span = Math.min(Math.max(Number(days) || 30, 1), 90);
  let rows;
  try {
    rows = unwrap(await db().rpc('bk_analytics', { p_vendor: vendorId, p_from: dhaka(-(span - 1)), p_to: dhaka() }));
  } catch (error) {
    if (/could not find the function|does not exist/i.test(error.message || '')) throw new HttpError(503, 'Analytics needs the latest database update (20261218120000_bookify_smart.sql).');
    throw error;
  }
  let demand = [];
  if (routeId) demand = unwrap(await db().rpc('bk_demand_by_weekday', { p_vendor: vendorId, p_route: uuid(routeId, 'Route') }));
  return { days: span, rows, demand };
}
