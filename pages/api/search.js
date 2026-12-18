import { route, text, isoDate, HttpError } from '../../src/server/http.js';
import { db, unwrap } from '../../src/server/db.js';
import { rateLimit } from '../../src/server/rateLimit.js';
import { fareContexts } from '../../src/server/segments.js';
import { legPrice, rankOptions } from '../../src/lib/fare.js';

export default route({
  async GET(req, res) {
    await rateLimit(req, 'search', { limit: 120, windowSeconds: 60 });
    const from = text(req.query.from, { max: 100, label: 'From' });
    const to = text(req.query.to, { max: 100, label: 'To' });
    const date = isoDate(req.query.date);
    if (from.toLowerCase() === to.toLowerCase()) throw new HttpError(400, 'Choose two different cities');
    res.setHeader('Cache-Control', 'no-store');
    const trips = unwrap(await db().rpc('bk_search_trips', { p_from: from, p_to: to, p_date: date }));
    // Coaches on a longer route that pass through both cities (e.g. Dhaka to Rangpur dropping at Bogura).
    let via = [];
    try {
      const hits = unwrap(await db().rpc('bk_search_via', { p_from: from, p_to: to, p_date: date }));
      const byRoute = new Map();
      for (const h of hits) {
        const k = `${h.route_origin}|${h.route_destination}`;
        if (!byRoute.has(k)) byRoute.set(k, []);
        byRoute.get(k).push(h);
      }
      for (const list of byRoute.values()) {
        const full = unwrap(await db().rpc('bk_search_trips', { p_from: list[0].route_origin, p_to: list[0].route_destination, p_date: date }));
        const wanted = new Map(list.map((h) => [h.trip_id, h]));
        via.push(...full.filter((t) => wanted.has(t.trip_id)).map((t) => ({ ...t, via: true, board_at: wanted.get(t.trip_id).board_at, drop_at: wanted.get(t.trip_id).drop_at })));
      }
    } catch (error) {
      // The live map migration may not be applied yet; direct trips still work.
      via = [];
      console.warn('Via search unavailable', error.message);
    }
    // Price coaches that only pass through: the fare for the stretch ridden, by distance (or the approved stop fare).
    let priced = via;
    try {
      const rows = via.length ? unwrap(await db().from('trips').select('id,permission_id').in('id', via.map((t) => t.trip_id))) : [];
      const contexts = await fareContexts(rows.map((r) => r.permission_id));
      priced = via.flatMap((t) => {
        const ctx = contexts.get(rows.find((r) => r.id === t.trip_id)?.permission_id);
        const leg = ctx && legPrice({ tripFare: t.fare, stops: ctx.stops, board: t.board_at, drop: t.drop_at, approved: ctx.approved, routeFare: ctx.routeFare });
        // Distance unknown for a stop: keep the coach at its full fare rather than hide it.
        if (!leg) return [{ ...t, full_fare: t.fare }];
        return [{ ...t, full_fare: t.fare, fare: Math.round(leg.fare * 100) / 100, segment_km: Math.round(leg.km), duration_min: Math.max(15, Math.round(t.duration_min * leg.km / leg.totalKm)) }];
      });
    } catch (error) {
      priced = via;
      console.warn('Segment fares unavailable', error.message);
    }
    const all = [...trips, ...priced];
    // Cheapest / fastest badges and how much each option saves against the dearest one.
    const ranked = new Map(rankOptions(all.map((t) => ({ id: t.trip_id, fare: Number(t.fare), duration_min: t.duration_min }))).map((o) => [o.id, o]));
    return { trips: all.map((t) => ({ ...t, badges: ranked.get(t.trip_id)?.badges || [], saving: ranked.get(t.trip_id)?.saving || 0 })) };
  },
});
