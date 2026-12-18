import { route, text, money, int, HttpError } from '../../../../src/server/http.js';
import { requireAdmin } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';

export default route({
  async GET(req) {
    await requireAdmin(req);
    return { coupons: unwrap(await db().from('coupons').select('id,code,description,discount_value,is_percentage,expiration_date,status,max_uses,per_user_limit,min_amount,max_discount,created_at').order('created_at', { ascending: false }).limit(200)) };
  },
  async POST(req) {
    const admin = await requireAdmin(req);
    const b = req.body || {};
    const code = text(b.code, { min: 3, max: 30, label: 'Code' }).toUpperCase();
    if (!/^[A-Z0-9_-]+$/.test(code)) throw new HttpError(400, 'Use letters, numbers, dash or underscore in the code');
    const isPercentage = b.isPercentage === true;
    const value = money(b.value, { min: 1, max: isPercentage ? 100 : 20000, label: 'Discount' });
    const expires = new Date(b.expiresAt);
    if (Number.isNaN(expires.getTime()) || expires <= new Date()) throw new HttpError(400, 'Choose an expiry date in the future');
    const row = {
      code, discount_value: value, is_percentage: isPercentage, expiration_date: expires.toISOString(), status: 'ACTIVE',
      description: b.description ? text(b.description, { max: 200, label: 'Description' }) : null,
      max_uses: b.maxUses ? int(b.maxUses, { min: 1, max: 1000000, label: 'Total uses' }) : null,
      per_user_limit: b.perUserLimit ? int(b.perUserLimit, { min: 1, max: 100, label: 'Uses per person' }) : 1,
      min_amount: b.minAmount ? money(b.minAmount, { min: 0, max: 100000, label: 'Minimum booking' }) : 0,
      max_discount: b.maxDiscount ? money(b.maxDiscount, { min: 1, max: 20000, label: 'Largest discount' }) : null,
    };
    const created = unwrap(await db().from('coupons').insert(row).select('id').single());
    unwrap(await db().from('audit_logs').insert({ actor_id: admin.id, action: 'COUPON_CREATED', entity: 'coupon', entity_id: created.id, details: { code } }));
    return { ok: true };
  },
  async PATCH(req) {
    const admin = await requireAdmin(req);
    const status = req.body?.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';
    const id = text(req.body?.id, { min: 36, max: 36, label: 'Coupon' });
    unwrap(await db().from('coupons').update({ status }).eq('id', id));
    unwrap(await db().from('audit_logs').insert({ actor_id: admin.id, action: 'COUPON_' + status, entity: 'coupon', entity_id: id, details: {} }));
    return { ok: true };
  },
});
