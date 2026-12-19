import { route } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';
import { buildVendorAdvisor } from '../../../src/lib/advisor.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    const fromIso = new Date(Date.now() - 30 * 86400000).toISOString();
    const toIso = new Date(Date.now() + 30 * 86400000).toISOString();

    const baseCols = 'id,code,name,model_no,reg_no,bus_type,status,bus_capacities(capacity_value)';
    let busRes = await db().from('buses').select(`${baseCols},charter_enabled,charter_rate_per_day`).eq('vendor_id', vendor.id);
    if (busRes.error && /charter_enabled|charter_rate_per_day/i.test(busRes.error.message || '')) {
      busRes = await db().from('buses').select(baseCols).eq('vendor_id', vendor.id);
    }
    const rawBuses = unwrap(busRes);

    const rawTrips = unwrap(await db().from('trips')
      .select('id,bus_id,route_id,permission_id,status,departure_at,arrival_at,fare,routes(start_point,end_point)')
      .eq('vendor_id', vendor.id)
      .gte('departure_at', fromIso)
      .lte('departure_at', toIso)
      .limit(500));

    const tripIds = rawTrips.map((t) => t.id);
    const rawBookings = tripIds.length
      ? unwrap(await db().from('bookings').select('trip_id,status,seat_count,total_amount').in('trip_id', tripIds).eq('status', 'CONFIRMED'))
      : [];

    const rawPerms = unwrap(await db().from('route_permissions')
      .select('id,route_id,bus_type,approved_fare,status')
      .eq('vendor_id', vendor.id)
      .eq('status', 'APPROVED'));

    const buses = rawBuses.map((b) => ({
      ...b,
      capacity: one(b.bus_capacities)?.capacity_value || 40,
    }));

    const trips = rawTrips.map((t) => {
      const rt = one(t.routes);
      return {
        ...t,
        origin: rt?.start_point || '',
        destination: rt?.end_point || '',
        route_name: rt ? `${rt.start_point} → ${rt.end_point}` : 'Route',
      };
    });

    return buildVendorAdvisor({ buses, trips, bookings: rawBookings, permissions: rawPerms });
  },
});
