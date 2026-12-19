import { route, uuid } from '../../../src/server/http.js';
import { requireAdmin } from '../../../src/server/auth.js';
import { absorbTripDelayWithBreak, loadIncidents, swapTripBus } from '../../../src/server/incidents.js';

export default route({
  async GET(req) {
    await requireAdmin(req);
    return loadIncidents(null);
  },
  async POST(req) {
    const user = await requireAdmin(req);
    const b = req.body || {};
    if (String(b.action || '').toUpperCase() === 'ABSORB_BREAK') {
      return absorbTripDelayWithBreak({
        actorId: user.id,
        vendorId: null,
        tripId: uuid(b.tripId, 'Trip'),
        breakMin: Number(b.breakMin || 60),
      });
    }
    return swapTripBus({
      actorId: user.id,
      vendorId: null,
      tripId: uuid(b.tripId, 'Trip'),
      newBusId: uuid(b.newBusId, 'Standby bus'),
      markOldOffDuty: Boolean(b.markOldOffDuty),
    });
  },
});
