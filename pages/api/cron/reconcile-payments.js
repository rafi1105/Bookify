import { route, HttpError } from '../../../src/server/http.js';
import { reconcilePayments, housekeeping } from '../../../src/server/reconcile.js';

// Run daily (vercel.json) or more often from any free scheduler with Authorization: Bearer <CRON_SECRET>.
// Confirms or fails payments whose gateway callback was lost, then prunes old counters and GPS fixes.
export default route({
  async GET(req) {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw new HttpError(401, 'Not authorised');
    const payments = await reconcilePayments();
    return { payments, housekeeping: await housekeeping() };
  },
});
