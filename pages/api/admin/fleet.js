import { route } from '../../../src/server/http.js';
import { requireAdmin } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';
import { syncTripStatus } from '../../../src/server/tripSync.js';
import { enrichFleetWithTraffic } from '../../../src/server/incidents.js';

export default route({
  async GET(req) {
    await requireAdmin(req);
    await syncTripStatus();
    const raw = unwrap(await db().rpc('bk_fleet_status', { p_vendor: null }));
    return { buses: await enrichFleetWithTraffic(raw), now: new Date().toISOString() };
  },
});
