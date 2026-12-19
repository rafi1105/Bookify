import { route, uuid } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { absorbTripDelayWithBreak, loadIncidents, swapTripBus } from '../../../src/server/incidents.js';

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    return loadIncidents(vendor.id);
  },
  async POST(req) {
    const { user, vendor } = await requireVendor(req);
    const b = req.body || {};
    if (String(b.action || '').toUpperCase() === 'ABSORB_BREAK') {
      return absorbTripDelayWithBreak({
        actorId: user.id,
        vendorId: vendor.id,
        tripId: uuid(b.tripId, 'Trip'),
        breakMin: Number(b.breakMin || 60),
      });
    }
    return swapTripBus({
      actorId: user.id,
      vendorId: vendor.id,
      tripId: uuid(b.tripId, 'Trip'),
      newBusId: uuid(b.newBusId, 'Standby bus'),
      markOldOffDuty: Boolean(b.markOldOffDuty),
    });
  },
});
