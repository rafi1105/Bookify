import { route, uuid, HttpError } from '../../../../src/server/http.js';
import { requireUser } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';
import { rateLimit } from '../../../../src/server/rateLimit.js';
import { fareContexts } from '../../../../src/server/segments.js';
import { legPrice } from '../../../../src/lib/fare.js';

// A passenger may keep at most this many unpaid holds on different trips at once.
const MAX_OPEN_HOLDS = 3;

export default route({
  async POST(req) {
    const user = await requireUser(req);
    await rateLimit(req, 'hold', { limit: 30, windowSeconds: 600, key: user.id });
    const trip = uuid(req.query.id, 'Trip');
    const seats = req.body?.seats;
    if (!Array.isArray(seats) || seats.some((s) => typeof s !== 'string' || s.length > 10)) throw new HttpError(400, 'Choose your seats');
    // Stops one account from locking up many trips. Re-holding the same trip replaces its old hold.
    const open = unwrap(await db().from('bookings').select('trip_id').eq('user_id', user.id).eq('status', 'PENDING_PAYMENT').gt('expires_at', new Date().toISOString()));
    if (!open.some((b) => b.trip_id === trip) && open.length >= MAX_OPEN_HOLDS) {
      throw new HttpError(409, `You already have ${MAX_OPEN_HOLDS} unpaid seat holds. Pay for or release one first.`);
    }
    const booking = unwrap(await db().rpc('bk_hold_seats', {
      p_user: user.id, p_trip: trip, p_seats: seats,
      p_boarding: uuid(req.body?.boardingId, 'Boarding point'), p_dropping: uuid(req.body?.droppingId, 'Dropping point'),
    }));
    // Price the ride for the stretch between the chosen stops (kilometre-proportional, or the admin-approved stop fare).
    let total = booking.total_amount;
    try {
      const [tripRow] = unwrap(await db().from('trips').select('permission_id,fare').eq('id', trip));
      const stopRows = unwrap(await db().from('route_stops').select('id,stop_name').in('id', [booking.boarding_stop_id, booking.dropping_stop_id]));
      const name = (id) => stopRows.find((s) => s.id === id)?.stop_name;
      const ctx = (await fareContexts([tripRow.permission_id])).get(tripRow.permission_id);
      const leg = ctx && legPrice({ tripFare: tripRow.fare, stops: ctx.stops, board: name(booking.boarding_stop_id), drop: name(booking.dropping_stop_id), approved: ctx.approved, routeFare: ctx.routeFare });
      if (leg && leg.fare < Number(tripRow.fare)) {
        const priced = unwrap(await db().rpc('bk_set_segment_fare', { p_user: user.id, p_booking: booking.id, p_unit_fare: Math.round(leg.fare * 100) / 100 }));
        total = priced.total_amount;
      }
    } catch (error) {
      // The smart-features migration may not be applied yet: keep the full fare rather than fail the booking.
      if (/could not find the function|does not exist/i.test(error.message || '')) {
        console.warn('Segment pricing skipped', error.message);
        return { bookingId: booking.id, pnr: booking.pnr, expiresAt: booking.expires_at, total };
      }
      // Never leave a hold priced wrongly: release it and ask the passenger to try again.
      await db().rpc('bk_release_hold', { p_user: user.id, p_booking: booking.id });
      console.error('Segment pricing failed', error.message);
      throw new HttpError(503, 'We could not price this ride. Please try again.');
    }
    return { bookingId: booking.id, pnr: booking.pnr, expiresAt: booking.expires_at, total };
  },
});
