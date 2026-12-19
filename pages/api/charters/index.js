import { route, text, uuid, isoDate, HttpError } from '../../../src/server/http.js';
import { requireUser } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';
import { estimateCharterPrice } from '../../../src/lib/charter.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);
const BUS_TYPES = new Set(['NON_AC', 'AC_ECONOMY', 'AC_BUSINESS', 'SLEEPER', 'DOUBLE_DECKER']);

function checkTableMissing(err) {
  if (err && /charter_requests|charter_messages/i.test(err.message || '')) {
    throw new HttpError(503, 'Vacation charter tables are not installed yet. Run the latest Supabase migration first.');
  }
}

export default route({
  async GET(req) {
    const user = await requireUser(req);
    const res = await db().from('charter_requests')
      .select('id,vendor_id,bus_id,origin,destination,start_date,end_date,passenger_count,bus_type,amenities,notes,contact_name,contact_phone,estimated_price,quoted_price,status,created_at,updated_at,vendors(company_name,contact_phone),buses(name,code,reg_no)')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(50);
    checkTableMissing(res.error);
    const rows = unwrap(res);
    return {
      requests: rows.map((r) => ({
        id: r.id,
        vendorId: r.vendor_id,
        vendorName: one(r.vendors)?.company_name || 'Operator',
        vendorPhone: one(r.vendors)?.contact_phone || null,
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

  async POST(req) {
    const user = await requireUser(req);
    const b = req.body || {};
    const vendorId = uuid(b.vendorId, 'Operator');
    const busId = b.busId ? uuid(b.busId, 'Bus') : null;
    const origin = text(b.origin, { min: 2, max: 120, label: 'Pickup city / location' });
    const destination = text(b.destination, { min: 2, max: 120, label: 'Vacation destination' });
    const startDate = isoDate(b.startDate, 'Start date');
    const endDate = isoDate(b.endDate || b.startDate, 'Return date');
    if (endDate < startDate) throw new HttpError(400, 'Return date must be on or after the start date');

    const passengerCount = Number(b.passengerCount);
    if (!Number.isInteger(passengerCount) || passengerCount < 1 || passengerCount > 120) {
      throw new HttpError(400, 'Passenger count must be between 1 and 120');
    }

    const vendor = unwrap(await db().from('vendors').select('id,status,approval_status').eq('id', vendorId).maybeSingle());
    if (!vendor || vendor.status !== 'ACTIVE' || vendor.approval_status !== 'APPROVED') {
      throw new HttpError(404, 'Selected operator is not available');
    }

    let busType = String(b.busType || 'AC_ECONOMY');
    let ratePerDay = null;
    if (busId) {
      let busRes = await db().from('buses').select('id,vendor_id,bus_type,status,charter_rate_per_day').eq('id', busId).eq('vendor_id', vendorId).maybeSingle();
      if (busRes.error && /charter_rate_per_day/i.test(busRes.error.message || '')) {
        busRes = await db().from('buses').select('id,vendor_id,bus_type,status').eq('id', busId).eq('vendor_id', vendorId).maybeSingle();
      }
      const bus = unwrap(busRes);
      if (!bus || bus.status !== 'ACTIVE') throw new HttpError(404, 'Selected bus is not available');
      busType = bus.bus_type;
      if (bus.charter_rate_per_day != null) ratePerDay = Number(bus.charter_rate_per_day);
    }
    if (!BUS_TYPES.has(busType)) throw new HttpError(400, 'Choose a valid coach class');

    const amenities = (Array.isArray(b.amenities) ? b.amenities : [])
      .filter((a) => typeof a === 'string')
      .map((a) => a.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 10);
    const notes = b.notes ? text(b.notes, { min: 0, max: 1000, label: 'Trip details' }) : '';
    const contactName = text(b.contactName, { min: 2, max: 100, label: 'Contact name' });
    const contactPhone = text(b.contactPhone, { min: 6, max: 30, label: 'Contact phone' });

    const { totalPrice } = estimateCharterPrice({ busType, startDate, endDate, ratePerDay });

    const ins = await db().from('charter_requests').insert({
      user_id: user.id,
      vendor_id: vendorId,
      bus_id: busId,
      origin,
      destination,
      start_date: startDate,
      end_date: endDate,
      passenger_count: passengerCount,
      bus_type: busType,
      amenities,
      notes: notes || null,
      contact_name: contactName,
      contact_phone: contactPhone,
      estimated_price: totalPrice,
      status: 'REQUESTED',
    }).select('id,estimated_price,status').single();
    checkTableMissing(ins.error);
    const created = unwrap(ins);

    if (notes) {
      await db().from('charter_messages').insert({
        request_id: created.id,
        sender_id: user.id,
        sender_role: 'PASSENGER',
        message: notes,
      });
    }

    return { id: created.id, estimatedPrice: Number(created.estimated_price), status: created.status };
  },
});
