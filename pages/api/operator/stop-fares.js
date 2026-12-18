import { route, uuid, text, money } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';

// A vendor proposes the fare from the route start to one stop. It counts only after an admin approves it.
export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    const proposals = unwrap(await db().from('stop_fare_proposals')
      .select('id,permission_id,stop_name,proposed_fare,status,admin_note,created_at,route_permissions(origin,destination,bus_type,approved_fare)')
      .eq('vendor_id', vendor.id).neq('status', 'SUPERSEDED').order('created_at', { ascending: false }).limit(200));
    const permissions = unwrap(await db().from('route_permissions').select('id,origin,destination,bus_type,approved_fare')
      .eq('vendor_id', vendor.id).eq('status', 'APPROVED'));
    const stops = unwrap(await db().from('route_stops').select('permission_id,stop_name,stop_type,sequence_order')
      .in('permission_id', permissions.map((p) => p.id)).neq('stop_type', 'BOARDING').order('sequence_order'));
    return { proposals, permissions: permissions.map((p) => ({ ...p, stops: stops.filter((s) => s.permission_id === p.id).map((s) => s.stop_name) })) };
  },
  async POST(req) {
    const { vendor } = await requireVendor(req);
    const b = req.body || {};
    unwrap(await db().rpc('bk_propose_stop_fare', {
      p_vendor: vendor.id, p_permission: uuid(b.permissionId, 'Route'),
      p_stop: text(b.stop, { min: 2, max: 100, label: 'Stop' }), p_fare: money(b.fare, { min: 1, max: 20000, label: 'Fare' }),
    }));
    return { ok: true };
  },
});
