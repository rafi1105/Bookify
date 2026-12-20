import { route, HttpError } from '../../../src/server/http.js';
import { requireAdmin } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';
import { buildDelayAnalytics } from '../../../src/lib/delayAnalytics.js';
import { dhakaToday } from '../../../src/lib/format.js';

export default route({
  GET: async (req) => {
    await requireAdmin(req);
    const [vendors, buses, trips] = await Promise.all([
      db().from('vendors').select('id, name').then(unwrap),
      db().from('buses').select('id, code, name, model_no, reg_no, bus_type, vendor_id').then(unwrap),
      db().from('trips')
        .select('id, bus_id, origin, destination, departure_at, arrival_at, status, delay_min, traffic_delay_min, vendor_id')
        .neq('status', 'CANCELLED')
        .order('departure_at', { ascending: false })
        .limit(400)
        .then(unwrap),
    ]);

    return buildDelayAnalytics({
      trips: trips || [],
      buses: buses || [],
      vendors: vendors || [],
      date: dhakaToday(),
    });
  },
  // Admin can update the approved route duration for BOTH directions of a corridor (e.g., Dhaka ↔ Bogura).
  PATCH: async (req) => {
    const admin = await requireAdmin(req);
    const origin = String(req.body?.origin || '').trim();
    const destination = String(req.body?.destination || '').trim();
    const durationMin = Math.round(Number(req.body?.durationMin));
    if (!origin || !destination) throw new HttpError(400, 'Origin and destination are required');
    if (!Number.isFinite(durationMin) || durationMin < 30 || durationMin > 1440) {
      throw new HttpError(400, 'Duration must be between 30 and 1440 minutes');
    }

    const perms = unwrap(await db().from('route_permissions')
      .select('id, origin, destination, approved_duration_min, status')
      .eq('status', 'APPROVED'));
    const oLow = origin.toLowerCase();
    const dLow = destination.toLowerCase();
    const matching = (perms || []).filter((p) => {
      const po = String(p.origin || '').trim().toLowerCase();
      const pd = String(p.destination || '').trim().toLowerCase();
      return (po === oLow && pd === dLow) || (po === dLow && pd === oLow);
    });
    if (!matching.length) {
      throw new HttpError(404, `No approved routes found for ${origin} ↔ ${destination}`);
    }

    const ids = matching.map((m) => m.id);
    unwrap(await db().from('route_permissions').update({ approved_duration_min: durationMin }).in('id', ids));

    await db().from('audit_logs').insert({
      actor_id: admin.id,
      action: 'ROUTE_DURATION_UPDATED',
      entity: 'route_permission',
      entity_id: ids[0],
      details: {
        corridor: `${origin} ↔ ${destination}`,
        duration_min: durationMin,
        previous_avg_min: Math.round(matching.reduce((s, m) => s + Number(m.approved_duration_min || 0), 0) / matching.length),
        updated_permissions: ids.length,
      },
    });

    return { ok: true, corridor: `${origin} ↔ ${destination}`, durationMin, updatedCount: ids.length };
  },
});
