import { route } from '../../../../src/server/http.js';
import { requireAdmin } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

export default route({
  async GET(req) {
    await requireAdmin(req);
    const status = ['PENDING', 'APPROVED', 'REJECTED'].includes(req.query.status) ? req.query.status : 'PENDING';
    const rows = unwrap(await db().from('stop_fare_proposals')
      .select('id,stop_name,proposed_fare,status,admin_note,created_at,vendors(company_name),route_permissions(origin,destination,bus_type,approved_fare)')
      .eq('status', status).order('created_at', { ascending: false }).limit(200));
    return { proposals: rows.map((r) => ({ ...r, vendors: one(r.vendors), route_permissions: one(r.route_permissions) })) };
  },
});
