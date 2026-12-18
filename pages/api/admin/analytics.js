import { route } from '../../../src/server/http.js';
import { requireAdmin } from '../../../src/server/auth.js';
import { loadAnalytics } from '../../../src/server/analytics.js';

export default route({
  async GET(req) {
    await requireAdmin(req);
    return loadAnalytics({ vendorId: null, days: req.query.days, routeId: req.query.route });
  },
});
