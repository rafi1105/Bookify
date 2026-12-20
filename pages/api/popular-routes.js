import { route, int } from '../../src/server/http.js';
import { db, unwrap } from '../../src/server/db.js';

export default route({
  async GET(req, res) {
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    const limit = req.query.limit ? int(req.query.limit, { min: 1, max: 60, label: 'Limit' }) : 8;
    const rows = unwrap(await db().rpc('bk_popular_routes', { p_limit: limit })) || [];
    if (rows.length > 0) return { routes: rows };

    // Fallback when upcoming trips sit outside the real-time 30-day window (e.g., simulation clock jumped ahead):
    // return all approved active routes grouped by origin → destination with their lowest approved fare.
    const perms = unwrap(await db()
      .from('route_permissions')
      .select('origin, destination, approved_fare, approved_duration_min, vendor_id')
      .eq('status', 'APPROVED'));

    const byKey = new Map();
    for (const p of perms || []) {
      const origin = String(p.origin || '').trim();
      const destination = String(p.destination || '').trim();
      if (!origin || !destination) continue;
      const k = `${origin.toLowerCase()}|${destination.toLowerCase()}`;
      const cur = byKey.get(k) || {
        origin,
        destination,
        min_fare: Infinity,
        min_duration_min: Infinity,
        trips: 0,
        operators: new Set(),
      };
      const fare = Number(p.approved_fare || 0);
      const dur = Number(p.approved_duration_min || 0);
      if (fare > 0 && fare < cur.min_fare) cur.min_fare = fare;
      if (dur > 0 && dur < cur.min_duration_min) cur.min_duration_min = dur;
      cur.trips += 1;
      if (p.vendor_id) cur.operators.add(p.vendor_id);
      byKey.set(k, cur);
    }

    const fallback = [...byKey.values()]
      .map((r) => ({
        origin: r.origin,
        destination: r.destination,
        min_fare: Number.isFinite(r.min_fare) ? r.min_fare : 0,
        min_duration_min: Number.isFinite(r.min_duration_min) ? r.min_duration_min : null,
        trips: r.trips,
        operators: r.operators.size,
      }))
      .sort((a, b) => b.operators - a.operators || a.origin.localeCompare(b.origin) || a.destination.localeCompare(b.destination))
      .slice(0, limit);

    return { routes: fallback };
  },
});
