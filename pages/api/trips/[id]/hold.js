import { route, uuid, HttpError } from '../../../../src/server/http.js';
import { requireUser } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';
import { rateLimit } from '../../../../src/server/rateLimit.js';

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
    return { bookingId: booking.id, pnr: booking.pnr, expiresAt: booking.expires_at, total: booking.total_amount };
  },
});
