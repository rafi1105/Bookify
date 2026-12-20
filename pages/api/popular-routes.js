import { route, int } from '../../src/server/http.js';
import { db, unwrap } from '../../src/server/db.js';

export default route({
  async GET(req, res) {
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    const limit = req.query.limit ? int(req.query.limit, { min: 1, max: 60, label: 'Limit' }) : 8;
    const rows = unwrap(await db().rpc('bk_popular_routes', { p_limit: limit })) || [];
    if (rows.length > 0) return { routes: rows };

    // Fallback when upcoming trips sit outside the real-time 30-day window (e.g., simulation clock jumped ahead):
    // return all approved active routes grouped by origin → destination with exact `bk_popular_routes` field names.
    const perms = unwrap(await db()
      .from('route_permissions')
      .select('route_id, origin, destination, approved_fare, approved_duration_min, vendor_id, routes(distance_km)')
      .eq('status', 'APPROVED'));

    const byKey = new Map();
    for (const p of perms || []) {
      const origin = String(p.origin || '').trim();
      const destination = String(p.destination || '').trim();
      if (!origin || !destination) continue;
      const k = `${origin.toLowerCase()}|${destination.toLowerCase()}`;
      const cur = byKey.get(k) || {
        route_id: p.route_id || k,
        origin,
        destination,
        lowest_fare: Infinity,
        duration_min: Infinity,
        distance_km: 0,
        upcoming_trips: 0,
        operators: new Set(),
      };
      const fare = Number(p.approved_fare || 0);
      const dur = Number(p.approved_duration_min || 0);
      const rt = Array.isArray(p.routes) ? p.routes[0] : p.routes;
      const dist = Number(rt?.distance_km || 0);
      if (fare > 0 && fare < cur.lowest_fare) cur.lowest_fare = fare;
      if (dur > 0 && dur < cur.duration_min) cur.duration_min = dur;
      if (dist > 0 && !cur.distance_km) cur.distance_km = dist;
      cur.upcoming_trips += 1;
      if (p.vendor_id) cur.operators.add(p.vendor_id);
      byKey.set(k, cur);
    }

    const fallback = [...byKey.values()]
      .map((r) => ({
        route_id: r.route_id,
        origin: r.origin,
        destination: r.destination,
        lowest_fare: Number.isFinite(r.lowest_fare) ? r.lowest_fare : 0,
        duration_min: Number.isFinite(r.duration_min) ? r.duration_min : null,
        distance_km: r.distance_km || 0,
        upcoming_trips: r.upcoming_trips,
        operators: r.operators.size,
      }))
      .sort((a, b) => b.operators - a.operators || a.origin.localeCompare(b.origin) || a.destination.localeCompare(b.destination))
      .slice(0, limit);

    return { routes: fallback };
  },
});
