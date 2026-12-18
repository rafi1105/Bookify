import { db, unwrap } from './db.js';
import { buildStops } from '../lib/fare.js';

// Stops (start city first) and admin-approved stop fares for each route permission, for fare maths.
export async function fareContexts(permissionIds) {
  const ids = [...new Set(permissionIds.filter(Boolean))];
  const map = new Map();
  if (!ids.length) return map;
  const perms = unwrap(await db().from('route_permissions').select('id,origin,approved_fare').in('id', ids));
  const stops = unwrap(await db().from('route_stops').select('permission_id,stop_name,stop_type,sequence_order').in('permission_id', ids));
  let approved = [];
  try {
    approved = unwrap(await db().from('stop_fare_proposals').select('permission_id,stop_name,proposed_fare').in('permission_id', ids).eq('status', 'APPROVED'));
  } catch (error) {
    // The smart-features migration may not be applied yet; distance-based fares still work.
    console.warn('Stop fares unavailable', error.message);
  }
  for (const p of perms) {
    map.set(p.id, {
      routeFare: Number(p.approved_fare),
      stops: buildStops(p.origin, stops.filter((s) => s.permission_id === p.id)),
      approved: Object.fromEntries(approved.filter((a) => a.permission_id === p.id).map((a) => [a.stop_name, Number(a.proposed_fare)])),
    });
  }
  return map;
}
