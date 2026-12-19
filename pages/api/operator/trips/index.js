import { route, uuid, money, isoDate, HttpError } from '../../../../src/server/http.js';
import { requireVendor } from '../../../../src/server/auth.js';
import { db, unwrap } from '../../../../src/server/db.js';
import { syncTripStatus } from '../../../../src/server/tripSync.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

export default route({
  async GET(req) {
    const { vendor } = await requireVendor(req);
    const scope = req.query.scope === 'past' ? 'past' : 'upcoming';
    await syncTripStatus();
    const nowIso = new Date().toISOString();
    let query = db().from('trips')
      .select('id,status,departure_at,arrival_at,dep_delay_min,traffic_delay_min,delay_cause,delay_note,fare,cancel_reason,routes(start_point,end_point),buses(name,reg_no,bus_capacities(capacity_value))')
      .eq('vendor_id', vendor.id).limit(200);
    query = scope === 'past'
      ? query.or(`status.eq.COMPLETED,and(status.eq.CANCELLED,departure_at.lt.${nowIso})`).order('departure_at', { ascending: false })
      : query.or(`status.in.(SCHEDULED,BOARDING,DELAYED,EN_ROUTE),and(status.eq.CANCELLED,departure_at.gte.${nowIso})`).order('departure_at');
    const trips = unwrap(await query);
    const ids = trips.map((t) => t.id);
    const items = ids.length ? unwrap(await db().from('booking_items').select('trip_id').in('trip_id', ids).eq('status', 'CONFIRMED')) : [];
    const sold = {};
    for (const i of items) sold[i.trip_id] = (sold[i.trip_id] || 0) + 1;
    return {
      trips: trips.map((t) => ({
        id: t.id, status: t.status, scheduledDepartureAt: t.departure_at,
        departureAt: new Date(new Date(t.departure_at).getTime() + t.dep_delay_min * 60000).toISOString(),
        arrivalAt: new Date(new Date(t.arrival_at).getTime() + (t.dep_delay_min + t.traffic_delay_min) * 60000).toISOString(), depDelayMin: t.dep_delay_min, trafficDelayMin: t.traffic_delay_min, delayCause: t.delay_cause, delayNote: t.delay_note, fare: Number(t.fare), cancelReason: t.cancel_reason,
        origin: one(t.routes).start_point, destination: one(t.routes).end_point, bus: one(t.buses).name, regNo: one(t.buses).reg_no,
        capacity: one(one(t.buses).bus_capacities).capacity_value, sold: sold[t.id] || 0,
      })),
    };
  },
  // Create a schedule: one or many dated trips.
  async POST(req) {
    const { vendor } = await requireVendor(req, { approvedOnly: true });
    const b = req.body || {};
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '')) throw new HttpError(400, 'Choose a departure time');
    const days = Array.isArray(b.days) ? b.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    const from = isoDate(b.from, 'Start date');
    const until = b.never ? null : isoDate(b.until, 'End date');
    const fare = money(b.fare, { min: 50, max: 20000, label: 'Fare' });
    const busId = uuid(b.busId, 'Bus');
    const permissionId = uuid(b.permissionId, 'Route');

    const callCreate = async (params) => {
      const res = await db().rpc('bk_create_schedule', params);
      // If the database does not yet have the 20261219120000 schedule rules migration applied,
      // `p_until = null` ("Never") is rejected by the older function; fall back to a 60-day horizon.
      if (params.p_until === null && res.error && /date range starting today or later|end date at most 90 days later/i.test(res.error.message || '') && !/\(or Never\)/i.test(res.error.message || '')) {
        const until60 = new Date(new Date(`${params.p_from}T12:00:00Z`).getTime() + 60 * 86400000).toISOString().slice(0, 10);
        return unwrap(await db().rpc('bk_create_schedule', { ...params, p_until: until60 }));
      }
      return unwrap(res);
    };

    const outbound = await callCreate({
      p_vendor: vendor.id,
      p_bus: busId,
      p_permission: permissionId,
      p_departure: b.time,
      p_days: days,
      p_from: from,
      p_until: until,
      p_fare: fare,
    });

    // Optional two-way return-trip auto-sync: schedule the reverse approved route on the same bus
    // after the chosen turnaround break (in minutes).
    let returnResult = null;
    if (b.returnPermissionId) {
      const retPermId = uuid(b.returnPermissionId, 'Return route');
      const turnaroundMin = Math.min(360, Math.max(10, Number(b.turnaroundMin) || 60));
      const outPerm = unwrap(await db().from('route_permissions').select('approved_duration_min').eq('id', permissionId).eq('vendor_id', vendor.id).maybeSingle());
      const retPerm = unwrap(await db().from('route_permissions').select('approved_fare').eq('id', retPermId).eq('vendor_id', vendor.id).eq('status', 'APPROVED').maybeSingle());
      if (outPerm && retPerm) {
        const [h, m] = b.time.split(':').map(Number);
        const totalMin = h * 60 + m + Number(outPerm.approved_duration_min || 0) + turnaroundMin;
        const dayOffset = Math.floor(totalMin / 1440);
        const remMin = totalMin % 1440;
        const retTime = `${String(Math.floor(remMin / 60)).padStart(2, '0')}:${String(remMin % 60).padStart(2, '0')}`;
        const shiftDate = (d, offset) => (d && offset ? new Date(new Date(`${d}T12:00:00Z`).getTime() + offset * 86400000).toISOString().slice(0, 10) : d);
        const retDays = dayOffset ? [...new Set(days.map((d) => (d + dayOffset) % 7))].sort((a, z) => a - z) : days;
        const retFare = Math.min(fare, Number(retPerm.approved_fare));
        returnResult = await callCreate({
          p_vendor: vendor.id,
          p_bus: busId,
          p_permission: retPermId,
          p_departure: retTime,
          p_days: retDays,
          p_from: shiftDate(from, dayOffset),
          p_until: shiftDate(until, dayOffset),
          p_fare: retFare >= 50 ? retFare : Number(retPerm.approved_fare),
        });
      }
    }

    if (returnResult) {
      return {
        ...outbound,
        trips_created: Number(outbound.trips_created || 0) + Number(returnResult.trips_created || 0),
        outbound_trips: Number(outbound.trips_created || 0),
        return_trips: Number(returnResult.trips_created || 0),
        return_schedule_id: returnResult.schedule_id || null,
      };
    }
    return outbound;
  },
});
