import { route } from '../../../src/server/http.js';
import { requireAdmin } from '../../../src/server/auth.js';
import { loadProxyHistory } from '../../../src/server/proxies.js';

export default route({
  GET: async (req) => {
    await requireAdmin(req);
    return loadProxyHistory({ vendorId: null });
  },
});
