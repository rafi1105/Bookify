import { route, HttpError } from '../../../../src/server/http.js';
import { requireVendor } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    const res = await db().from('charter_requests')
      .select('id,user_id,bus_id,origin,destination,start_date,end_date,passenger_count,bus_type,amenities,notes,contact_name,contact_phone,estimated_price,quoted_price,status,created_at,updated_at,buses(name,code,reg_no)')
      .eq('vendor_id', vendor.id)
      .order('updated_at', { ascending: false })
      .limit(100);
    if (res.error && /charter_requests/i.test(res.error.message || '')) {
      throw new HttpError(503, 'Vacation charter tables are not installed yet. Run the latest Supabase migration first.');
    }
    const rows = unwrap(res);
    return {
      requests: rows.map((r) => ({
        id: r.id,
        busId: r.bus_id,
        busName: one(r.buses)?.name || null,
        busCode: one(r.buses)?.code || null,
        busRegNo: one(r.buses)?.reg_no || null,
        origin: r.origin,
        destination: r.destination,
        startDate: r.start_date,
        endDate: r.end_date,
        passengerCount: r.passenger_count,
        busType: r.bus_type,
        amenities: r.amenities || [],
        notes: r.notes || '',
        contactName: r.contact_name,
        contactPhone: r.contact_phone,
        estimatedPrice: Number(r.estimated_price),
        quotedPrice: r.quoted_price != null ? Number(r.quoted_price) : null,
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    };
  },
});
