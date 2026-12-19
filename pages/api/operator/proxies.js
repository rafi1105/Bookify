import { route } from '../../../src/server/http.js';
import { requireVendor } from '../../../src/server/auth.js';
import { loadProxyHistory } from '../../../src/server/proxies.js';

export default route({
  GET: async (req) => {
    const { vendor } = await requireVendor(req);
    return loadProxyHistory({ vendorId: vendor.id });
  },
});
