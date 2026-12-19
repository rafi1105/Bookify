import { route, uuid } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

// Repeating ("Never ends") schedules of this operator, and a way to stop one.
export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    const rows = unwrap(await db().from('trip_schedules')
      .select('id,departure_time,days_of_week,valid_from,base_price,routes(start_point,end_point),buses(name,reg_no)')
      .eq('vendor_id', vendor.id).eq('active', true).is('valid_until', null).order('created_at', { ascending: false }).limit(50));
    return {
      schedules: rows.map((s) => ({
        id: s.id, time: String(s.departure_time).slice(0, 5), days: s.days_of_week, from: s.valid_from, fare: Number(s.base_price),
        origin: one(s.routes)?.start_point, destination: one(s.routes)?.end_point, bus: one(s.buses)?.name, regNo: one(s.buses)?.reg_no,
      })),
    };
  },
  async DELETE(req) {
    const { vendor } = await requireVendor(req);
    const removed = unwrap(await db().rpc('bk_stop_schedule', { p_vendor: vendor.id, p_schedule: uuid(req.query.id, 'Schedule') }));
    return { removed };
  },
});
