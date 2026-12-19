import { route } from '../../../src/server/http.js';
import { db, unwrap } from '../../../src/server/db.js';
import { DEFAULT_DAILY_RATE } from '../../../src/lib/charter.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

// Public catalogue of active operators and buses available for custom vacation / charter requests.
export default route({
  async GET(_req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const vendors = unwrap(await db().from('vendors')
      .select('id,company_name,contact_phone,contact_email,bus_operators(operator_name)')
      .eq('status', 'ACTIVE')
      .eq('approval_status', 'APPROVED')
      .order('company_name'));

    const baseCols = 'id,vendor_id,code,name,model_no,bus_type,amenities,image_url,bus_capacities(capacity_value)';
    let busRes = await db().from('buses')
      .select(`${baseCols},charter_enabled,charter_rate_per_day`)
      .eq('status', 'ACTIVE')
      .order('name');
    if (busRes.error && /charter_enabled|charter_rate_per_day/i.test(busRes.error.message || '')) {
      busRes = await db().from('buses').select(baseCols).eq('status', 'ACTIVE').order('name');
    }
    const buses = unwrap(busRes);

    const byVendor = new Map();
    for (const b of buses) {
      const rate = b.charter_rate_per_day != null ? Number(b.charter_rate_per_day) : (DEFAULT_DAILY_RATE[b.bus_type] || DEFAULT_DAILY_RATE.AC_ECONOMY);
      const item = {
        id: b.id,
        vendorId: b.vendor_id,
        code: b.code,
        name: b.name || b.model_no,
        modelNo: b.model_no,
        busType: b.bus_type,
        capacity: one(b.bus_capacities)?.capacity_value || 40,
        amenities: b.amenities || [],
        imageUrl: b.image_url || null,
        charterEnabled: Boolean(b.charter_enabled),
        dailyRate: rate,
      };
      if (!byVendor.has(b.vendor_id)) byVendor.set(b.vendor_id, []);
      byVendor.get(b.vendor_id).push(item);
    }

    const operators = vendors
      .map((v) => {
        const list = (byVendor.get(v.id) || []).sort((a, b) => (b.charterEnabled ? 1 : 0) - (a.charterEnabled ? 1 : 0) || b.amenities.length - a.amenities.length);
        const opName = one(v.bus_operators)?.operator_name || v.company_name;
        const minDailyRate = list.length ? Math.min(...list.map((b) => b.dailyRate)) : DEFAULT_DAILY_RATE.NON_AC;
        return {
          vendorId: v.id,
          name: opName,
          companyName: v.company_name,
          contactPhone: v.contact_phone || null,
          busCount: list.length,
          charterBusCount: list.filter((b) => b.charterEnabled).length,
          minDailyRate,
          buses: list,
        };
      })
      .filter((o) => o.busCount > 0)
      .sort((a, b) => b.charterBusCount - a.charterBusCount || b.busCount - a.busCount || a.name.localeCompare(b.name));

    return { operators };
  },
});
