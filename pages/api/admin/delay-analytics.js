import { route } from '../../../src/server/http.js';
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
});
