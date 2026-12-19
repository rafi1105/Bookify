import { route } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { db, unwrap } from '../../../src/server/db.js';
import { syncTripStatus } from '../../../src/server/tripSync.js';
import { enrichFleetWithTraffic } from '../../../src/server/incidents.js';

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    await syncTripStatus();
    const raw = unwrap(await db().rpc('bk_fleet_status', { p_vendor: vendor.id }));
    return { buses: await enrichFleetWithTraffic(raw), now: new Date().toISOString() };
  },
});
