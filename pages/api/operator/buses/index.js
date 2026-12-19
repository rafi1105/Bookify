import { route, text, int, HttpError } from '../../../../src/server/http.js';
import { requireVendor } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';
import { buildLayout } from '../../../../src/lib/layout.js';

import { COACH_CLASSES as BUS_TYPES } from '../../../../src/lib/classes.js';
import { imageUrl } from '../../../../src/server/validate.js';

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    const rows = unwrap(await db().from('buses')
      .select('id,code,name,model_no,reg_no,bus_type,status,condition,image_url,amenities,bus_capacities(capacity_value,seat_layout_json)')
      .eq('vendor_id', vendor.id).order('created_at', { ascending: false }));
    // Check bus availability either for a single window (?at=&minutes=) or a full schedule range
    // (?from=&until=&never=&time=&days=&minutes=), using the exact same overlap rule as publishing trips.
    const minutes = Number(req.query.minutes);
    const taken = new Map();
    const one = (v) => (Array.isArray(v) ? v[0] : v);
    const routeLabel = (r) => {
      const obj = one(r);
      return [obj?.start_point, obj?.end_point].filter(Boolean).join(' → ');
    };

    if (Number.isFinite(minutes) && minutes >= 15 && minutes <= 1440 && rows.length) {
      const fromStr = String(req.query.from || '');
      const timeStr = String(req.query.time || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromStr) && /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr)) {
        const never = req.query.never === '1' || req.query.never === 'true';
        const untilStr = String(req.query.until || '');
        const startMs = new Date(`${fromStr}T00:00:00+06:00`).getTime();
        const horizonDays = never || !/^\d{4}-\d{2}-\d{2}$/.test(untilStr)
          ? 60
          : Math.min(90, Math.max(0, Math.round((new Date(`${untilStr}T00:00:00+06:00`).getTime() - startMs) / 86400000)));
        const rawDays = String(req.query.days || '0,1,2,3,4,5,6').split(',').map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
        const daySet = new Set(rawDays.length ? rawDays : [0, 1, 2, 3, 4, 5, 6]);

        // Build all candidate [starts, finish) windows for this schedule.
        const windows = [];
        for (let i = 0; i <= horizonDays; i += 1) {
          const d = new Date(startMs + i * 86400000);
          const iso = new Date(d.getTime() + 6 * 3600000).toISOString().slice(0, 10);
          const dow = new Date(`${iso}T12:00:00Z`).getUTCDay();
          if (!daySet.has(dow)) continue;
          const s = new Date(`${iso}T${timeStr}:00+06:00`).getTime();
          windows.push([s, s + minutes * 60000]);
        }

        if (windows.length) {
          const rangeStart = new Date(windows[0][0] - 24 * 3600000).toISOString();
          const rangeEnd = new Date(windows[windows.length - 1][1]).toISOString();
          const trips = unwrap(await db().from('trips')
            .select('bus_id,departure_at,arrival_at,dep_delay_min,traffic_delay_min,routes(start_point,end_point)')
            .in('bus_id', rows.map((b) => b.id))
            .neq('status', 'CANCELLED')
            .lt('departure_at', rangeEnd)
            .gt('arrival_at', rangeStart)
            .order('departure_at'));

          const byBus = new Map();
          for (const t of trips) {
            if (!byBus.has(t.bus_id)) byBus.set(t.bus_id, []);
            const dep = new Date(t.departure_at).getTime() + Number(t.dep_delay_min || 0) * 60000;
            const arr = new Date(t.arrival_at).getTime() + (Number(t.dep_delay_min || 0) + Number(t.traffic_delay_min || 0)) * 60000;
            byBus.get(t.bus_id).push({ dep, arr, departure_at: t.departure_at, arrival_at: t.arrival_at, route: routeLabel(t.routes) });
          }

          for (const [busId, busTrips] of byBus.entries()) {
            let first = null;
            let conflicts = 0;
            for (const [wStart, wEnd] of windows) {
              const hit = busTrips.find((t) => t.dep < wEnd && t.arr > wStart);
              if (hit) {
                conflicts += 1;
                if (!first) first = hit;
              }
            }
            if (first) {
              taken.set(busId, { departure_at: first.departure_at, arrival_at: first.arrival_at, route: first.route, conflicts });
            }
          }
        }
      } else {
        const at = new Date(String(req.query.at || ''));
        if (!Number.isNaN(at.getTime())) {
          const end = new Date(at.getTime() + minutes * 60000);
          const busy = unwrap(await db().from('trips').select('bus_id,departure_at,arrival_at,routes(start_point,end_point)')
            .in('bus_id', rows.map((b) => b.id)).neq('status', 'CANCELLED')
            .lt('departure_at', end.toISOString()).gt('arrival_at', at.toISOString()).order('departure_at'));
          for (const t of busy) {
            if (!taken.has(t.bus_id)) taken.set(t.bus_id, { departure_at: t.departure_at, arrival_at: t.arrival_at, route: routeLabel(t.routes), conflicts: 1 });
          }
        }
      }
    }
    return { buses: rows.map((b) => ({ ...b, assigned: taken.get(b.id) || null, capacity: b.bus_capacities?.capacity_value, layout: b.bus_capacities?.seat_layout_json, bus_capacities: undefined })) };
  },
  async POST(req) {
    const { vendor } = await requireVendor(req);
    const b = req.body || {};
    const busType = BUS_TYPES.includes(b.busType) ? b.busType : null;
    if (!busType) throw new HttpError(400, 'Choose a coach class');
    let built;
    try {
      built = buildLayout({ pattern: b.pattern, rows: int(b.rows, { min: 2, max: 20, label: 'Rows' }), kind: b.kind, decks: int(b.decks ?? 1, { min: 1, max: 2, label: 'Decks' }) });
    } catch (error) {
      throw new HttpError(400, error.message);
    }
    const brand = unwrap(await db().from('bus_operators').select('id').eq('vendor_id', vendor.id).limit(1).single());
    const amenities = Array.isArray(b.amenities) ? b.amenities.filter((a) => typeof a === 'string').map((a) => a.trim().slice(0, 40)).filter(Boolean).slice(0, 10) : [];
    const capacity = unwrap(await db().from('bus_capacities').insert({
      capacity_value: built.seatCount, seat_layout_json: built.layout, vendor_id: vendor.id, name: `${b.pattern} ${built.seatCount} seats`,
    }).select('id').single());
    const bus = unwrap(await db().from('buses').insert({
      operator_id: brand.id, vendor_id: vendor.id, reg_no: text(b.regNo, { min: 4, max: 100, label: 'Registration number' }).toUpperCase(),
      model_no: text(b.modelNo, { min: 1, max: 100, label: 'Model' }), name: text(b.name, { min: 2, max: 100, label: 'Coach name' }),
      bus_type: busType, capacity_id: capacity.id, amenities, status: 'ACTIVE', image_url: imageUrl(b.imageUrl),
    }).select('id,code').single());
    return { id: bus.id, code: bus.code };
  },
});
