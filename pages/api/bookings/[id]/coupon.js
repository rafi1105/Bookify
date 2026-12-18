import { route, uuid, text } from '../../../../src/server/http.js';
import { requireUser } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';
import { rateLimit } from '../../../../src/server/rateLimit.js';

const shape = (b) => ({ total: Number(b.total_amount), discount: Number(b.discount_amount || 0) });

export default route({
  async POST(req) {
    const user = await requireUser(req);
    await rateLimit(req, 'coupon', { limit: 20, windowSeconds: 600, key: user.id });
    const booking = unwrap(await db().rpc('bk_apply_coupon', { p_user: user.id, p_booking: uuid(req.query.id, 'Booking'), p_code: text(req.body?.code, { min: 2, max: 50, label: 'Coupon code' }) }));
    return shape(booking);
  },
  async DELETE(req) {
    const user = await requireUser(req);
    const booking = unwrap(await db().rpc('bk_remove_coupon', { p_user: user.id, p_booking: uuid(req.query.id, 'Booking') }));
    return shape(booking);
  },
});
