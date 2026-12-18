import { route, uuid, text, HttpError } from '../../../../src/server/http.js';
import { requireAdmin } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';

export default route({
  async PATCH(req) {
    const admin = await requireAdmin(req);
    const action = req.body?.action;
    if (action !== 'approve' && action !== 'reject') throw new HttpError(400, 'Unknown action');
    const note = action === 'reject' ? text(req.body?.note, { min: 5, max: 300, label: 'Note' }) : (req.body?.note ? text(req.body.note, { max: 300, label: 'Note' }) : null);
    unwrap(await db().rpc('bk_decide_stop_fare', { p_admin: admin.id, p_id: uuid(req.query.id, 'Proposal'), p_approve: action === 'approve', p_note: note }));
    return { ok: true };
  },
});
