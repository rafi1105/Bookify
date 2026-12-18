import { route, uuid } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    let rows = [];
    try {
      rows = unwrap(await db().from('notifications')
        .select('id,kind,trip_id,title,body,payload,created_at,updated_at,read_at,resolved_at,trips(departure_at,dep_delay_min,traffic_delay_min,status)')
        .eq('vendor_id', vendor.id).order('updated_at', { ascending: false }).limit(50));
    } catch (error) {
      // The smart-features migration may not be applied yet.
      console.warn('Notifications unavailable', error.message);
    }
    const notifications = rows.map((n) => ({ ...n, trips: Array.isArray(n.trips) ? n.trips[0] : n.trips }));
    return { notifications, unread: notifications.filter((n) => !n.read_at && !n.resolved_at).length };
  },
  async PATCH(req) {
    const { vendor } = await requireVendor(req);
    let q = db().from('notifications').update({ read_at: new Date().toISOString() }).eq('vendor_id', vendor.id).is('read_at', null);
    if (req.body?.id) q = q.eq('id', uuid(req.body.id, 'Notification'));
    unwrap(await q);
    return { ok: true };
  },
});
