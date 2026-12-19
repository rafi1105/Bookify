import { route, text, uuid, HttpError } from '../../../src/server/http.js';
import { requireUser } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

export default route({
  async GET(req) {
    const user = await requireUser(req);
    const id = uuid(req.query.id, 'Charter request');
    const row = unwrap(await db().from('charter_requests')
      .select('id,user_id,vendor_id,bus_id,origin,destination,start_date,end_date,passenger_count,bus_type,amenities,notes,contact_name,contact_phone,estimated_price,quoted_price,status,created_at,updated_at,vendors(company_name,contact_phone,contact_email),buses(name,code,reg_no,bus_type)')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle());
    if (!row) throw new HttpError(404, 'Charter request not found');

    const msgs = unwrap(await db().from('charter_messages')
      .select('id,sender_role,message,quoted_price,created_at,users(name)')
      .eq('request_id', id)
      .order('created_at', { ascending: true }));

    return {
      request: {
        id: row.id,
        vendorId: row.vendor_id,
        vendorName: one(row.vendors)?.company_name || 'Operator',
        vendorPhone: one(row.vendors)?.contact_phone || null,
        vendorEmail: one(row.vendors)?.contact_email || null,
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
        senderName: one(m.users)?.name || (m.sender_role === 'OPERATOR' ? 'Operator' : 'You'),
        message: m.message,
        quotedPrice: m.quoted_price != null ? Number(m.quoted_price) : null,
        createdAt: m.created_at,
      })),
    };
  },

  async POST(req) {
    const user = await requireUser(req);
    const id = uuid(req.query.id, 'Charter request');
    const message = text(req.body?.message, { min: 1, max: 1000, label: 'Message' });

    const existing = unwrap(await db().from('charter_requests')
      .select('id,status')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle());
    if (!existing) throw new HttpError(404, 'Charter request not found');
    if (['CANCELLED', 'DECLINED'].includes(existing.status)) {
      throw new HttpError(409, 'This charter request is closed');
    }

    unwrap(await db().from('charter_messages').insert({
      request_id: id,
      sender_id: user.id,
      sender_role: 'PASSENGER',
      message,
    }));
    unwrap(await db().from('charter_requests').update({ updated_at: new Date().toISOString() }).eq('id', id));
    return { ok: true };
  },

  async PATCH(req) {
    const user = await requireUser(req);
    const id = uuid(req.query.id, 'Charter request');
    const action = String(req.body?.action || '').toUpperCase();

    const existing = unwrap(await db().from('charter_requests')
      .select('id,status,quoted_price')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle());
    if (!existing) throw new HttpError(404, 'Charter request not found');

    if (action === 'ACCEPT') {
      if (existing.status !== 'QUOTED' || existing.quoted_price == null) {
        throw new HttpError(409, 'Wait for the operator to send a quoted total trip price before accepting');
      }
      unwrap(await db().from('charter_requests')
        .update({ status: 'ACCEPTED', updated_at: new Date().toISOString() })
        .eq('id', id));
      unwrap(await db().from('charter_messages').insert({
        request_id: id,
        sender_id: user.id,
        sender_role: 'PASSENGER',
        message: `Accepted the quoted total trip price of BDT ${Number(existing.quoted_price).toLocaleString('en-BD')}.`,
        quoted_price: existing.quoted_price,
      }));
      return { ok: true, status: 'ACCEPTED' };
    }

    if (action === 'CANCEL') {
      if (['CANCELLED', 'DECLINED'].includes(existing.status)) {
        throw new HttpError(409, 'This request is already closed');
      }
      unwrap(await db().from('charter_requests')
        .update({ status: 'CANCELLED', updated_at: new Date().toISOString() })
        .eq('id', id));
      unwrap(await db().from('charter_messages').insert({
        request_id: id,
        sender_id: user.id,
        sender_role: 'PASSENGER',
        message: 'Cancelled this charter request.',
      }));
      return { ok: true, status: 'CANCELLED' };
    }

    throw new HttpError(400, 'Choose a valid action (ACCEPT or CANCEL)');
  },
});
