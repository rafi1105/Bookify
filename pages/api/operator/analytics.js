import { route } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { loadAnalytics } from '../../../src/server/analytics.js';

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    return loadAnalytics({ vendorId: vendor.id, days: req.query.days, routeId: req.query.route });
  },
});
