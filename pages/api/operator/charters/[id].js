import { route, text, uuid, money, HttpError } from '../../../../src/server/http.js';
import { requireVendor } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    const id = uuid(req.query.id, 'Charter request');
    const row = unwrap(await db().from('charter_requests')
      .select('id,user_id,vendor_id,bus_id,origin,destination,start_date,end_date,passenger_count,bus_type,amenities,notes,contact_name,contact_phone,estimated_price,quoted_price,status,created_at,updated_at,buses(name,code,reg_no)')
      .eq('id', id)
      .eq('vendor_id', vendor.id)
      .maybeSingle());
    if (!row) throw new HttpError(404, 'Charter request not found');

    const msgs = unwrap(await db().from('charter_messages')
      .select('id,sender_role,message,quoted_price,created_at,users(name)')
      .eq('request_id', id)
      .order('created_at', { ascending: true }));

    const buses = unwrap(await db().from('buses')
      .select('id,code,name,reg_no,bus_type,status,bus_capacities(capacity_value)')
      .eq('vendor_id', vendor.id)
      .eq('status', 'ACTIVE')
      .order('name'));

    return {
      request: {
        id: row.id,
        busId: row.bus_id,
        busName: one(row.buses)?.name || null,
        busCode: one(row.buses)?.code || null,
        busRegNo: one(row.buses)?.reg_no || null,
        origin: row.origin,
        destination: row.destination,
        startDate: row.start_date,
        endDate: row.end_date,
        passengerCount: row.passenger_count,
        busType: row.bus_type,
        amenities: row.amenities || [],
        notes: row.notes || '',
        contactName: row.contact_name,
        contactPhone: row.contact_phone,
        estimatedPrice: Number(row.estimated_price),
        quotedPrice: row.quoted_price != null ? Number(row.quoted_price) : null,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
      messages: msgs.map((m) => ({
        id: m.id,
        senderRole: m.sender_role,
        senderName: one(m.users)?.name || (m.sender_role === 'OPERATOR' ? 'Operator' : row.contact_name),
        message: m.message,
        quotedPrice: m.quoted_price != null ? Number(m.quoted_price) : null,
        createdAt: m.created_at,
      })),
      buses: buses.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        regNo: b.reg_no,
        busType: b.bus_type,
        capacity: one(b.bus_capacities)?.capacity_value || 40,
      })),
    };
  },

  async POST(req) {
    const { user, vendor } = await requireVendor(req);
    const id = uuid(req.query.id, 'Charter request');
    const message = text(req.body?.message, { min: 1, max: 1000, label: 'Message' });

    const existing = unwrap(await db().from('charter_requests')
      .select('id,status')
      .eq('id', id)
      .eq('vendor_id', vendor.id)
      .maybeSingle());
    if (!existing) throw new HttpError(404, 'Charter request not found');
    if (['CANCELLED', 'DECLINED'].includes(existing.status)) {
      throw new HttpError(409, 'This charter request is closed');
    }

    unwrap(await db().from('charter_messages').insert({
      request_id: id,
      sender_id: user.id,
      sender_role: 'OPERATOR',
      message,
    }));
    unwrap(await db().from('charter_requests').update({ updated_at: new Date().toISOString() }).eq('id', id));
    return { ok: true };
  },

  async PATCH(req) {
    const { user, vendor } = await requireVendor(req);
    const id = uuid(req.query.id, 'Charter request');
    const b = req.body || {};

    const existing = unwrap(await db().from('charter_requests')
      .select('id,status,bus_id,quoted_price')
      .eq('id', id)
      .eq('vendor_id', vendor.id)
      .maybeSingle());
    if (!existing) throw new HttpError(404, 'Charter request not found');
    if (['CANCELLED', 'DECLINED'].includes(existing.status)) {
      throw new HttpError(409, 'This charter request is already closed');
    }

    const action = String(b.action || 'QUOTE').toUpperCase();
    if (action === 'DECLINE') {
      const reason = b.message ? text(b.message, { min: 2, max: 500, label: 'Reason' }) : 'Unable to accommodate this vacation trip request.';
      unwrap(await db().from('charter_requests')
        .update({ status: 'DECLINED', updated_at: new Date().toISOString() })
        .eq('id', id));
      unwrap(await db().from('charter_messages').insert({
        request_id: id,
        sender_id: user.id,
        sender_role: 'OPERATOR',
        message: reason,
      }));
      return { ok: true, status: 'DECLINED' };
    }

    const quotedPrice = money(b.quotedPrice, { min: 1000, max: 5000000, label: 'Total trip price' });
    let busId = existing.bus_id;
    if (b.busId) {
      const chosen = uuid(b.busId, 'Bus');
      const bus = unwrap(await db().from('buses').select('id,status').eq('id', chosen).eq('vendor_id', vendor.id).maybeSingle());
      if (!bus || bus.status !== 'ACTIVE') throw new HttpError(404, 'Selected bus is not available');
      busId = bus.id;
    }

    const nextStatus = existing.status === 'ACCEPTED' ? 'ACCEPTED' : 'QUOTED';
    unwrap(await db().from('charter_requests')
      .update({
        quoted_price: quotedPrice,
        bus_id: busId,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id));

    const note = b.message ? text(b.message, { min: 1, max: 1000, label: 'Note' }) : `Sent a total trip quote of BDT ${quotedPrice.toLocaleString('en-BD')}.`;
    unwrap(await db().from('charter_messages').insert({
      request_id: id,
      sender_id: user.id,
      sender_role: 'OPERATOR',
      message: note,
      quoted_price: quotedPrice,
    }));

    return { ok: true, status: nextStatus, quotedPrice };
  },
});
