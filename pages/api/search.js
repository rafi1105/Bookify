import { route, text, isoDate, HttpError } from '../../src/server/http.js';
import { db, unwrap } from '../../src/server/db.js';
import { rateLimit } from '../../src/server/rateLimit.js';
import { fareContexts } from '../../src/server/segments.js';
import { compareRecommended, legPrice, rankOptions } from '../../src/lib/fare.js';
import { buildTrafficAdvisory, forecastTrafficAt } from '../../src/lib/trafficAdvisor.js';
import { matchCorridorLeg } from '../../src/lib/map/corridors.js';

const one = (v) => (Array.isArray(v) ? v[0] : v);

export default route({
  async GET(req, res) {
    await rateLimit(req, 'search', { limit: 120, windowSeconds: 60 });
    const from = text(req.query.from, { max: 100, label: 'From' });
    const to = text(req.query.to, { max: 100, label: 'To' });
    const date = isoDate(req.query.date);
    if (from.toLowerCase() === to.toLowerCase()) throw new HttpError(400, 'Choose two different cities');
    res.setHeader('Cache-Control', 'no-store');
    const trips = unwrap(await db().rpc('bk_search_trips', { p_from: from, p_to: to, p_date: date }));
    // Coaches on a longer route that pass through both cities (e.g. Dhaka to Rangpur dropping at Bogura).
    let via = [];
    try {
      const hits = unwrap(await db().rpc('bk_search_via', { p_from: from, p_to: to, p_date: date }));
      const byRoute = new Map();
      for (const h of hits) {
        const k = `${h.route_origin}|${h.route_destination}`;
        if (!byRoute.has(k)) byRoute.set(k, []);
        byRoute.get(k).push(h);
      }
      for (const list of byRoute.values()) {
        const full = unwrap(await db().rpc('bk_search_trips', { p_from: list[0].route_origin, p_to: list[0].route_destination, p_date: date }));
        const wanted = new Map(list.map((h) => [h.trip_id, h]));
        via.push(...full.filter((t) => wanted.has(t.trip_id)).map((t) => ({ ...t, via: true, board_at: wanted.get(t.trip_id).board_at, drop_at: wanted.get(t.trip_id).drop_at })));
      }
    } catch (error) {
      // The live map migration may not be applied yet; direct trips still work.
      via = [];
      console.warn('Via search unavailable', error.message);
    }
    // Price coaches that only pass through: the fare for the stretch ridden, by distance (or the approved stop fare).
    let priced = via;
    try {
      const rows = via.length ? unwrap(await db().from('trips').select('id,permission_id').in('id', via.map((t) => t.trip_id))) : [];
      const contexts = await fareContexts(rows.map((r) => r.permission_id));
      priced = via.flatMap((t) => {
        const ctx = contexts.get(rows.find((r) => r.id === t.trip_id)?.permission_id);
        const leg = ctx && legPrice({ tripFare: t.fare, stops: ctx.stops, board: t.board_at, drop: t.drop_at, approved: ctx.approved, routeFare: ctx.routeFare });
        // Distance unknown for a stop: keep the coach at its full fare rather than hide it.
        if (!leg) return [{ ...t, full_fare: t.fare }];
        return [{ ...t, full_fare: t.fare, fare: Math.round(leg.fare * 100) / 100, segment_km: Math.round(leg.km), duration_min: Math.max(15, Math.round(t.duration_min * leg.km / leg.totalKm)) }];
      });
    } catch (error) {
      priced = via;
      console.warn('Segment fares unavailable', error.message);
    }

    // Automatic highway-corridor fallback: if a longer route (e.g. Rajshahi → Dhaka) is running
    // on this date and passes through the searched districts (e.g. Rajshahi → Tangail), include it
    // automatically even if intermediate districts were not yet added to route_stops.
    const existingIds = new Set([...trips, ...priced].map((t) => t.trip_id));
    try {
      const dayStart = new Date(`${date}T00:00:00+06:00`).toISOString();
      const dayEnd = new Date(`${date}T23:59:59+06:00`).toISOString();
      const dayTrips = unwrap(await db().from('trips')
        .select('id,departure_at,arrival_at,dep_delay_min,traffic_delay_min,fare,status,routes(start_point,end_point),buses(name,code,bus_type,image_url,amenities,bus_capacities(capacity_value,seat_layout_json)),vendors(company_name)')
        .gte('departure_at', dayStart)
        .lte('departure_at', dayEnd)
        .in('status', ['SCHEDULED', 'BOARDING', 'DELAYED', 'EN_ROUTE'])
        .limit(120));

      for (const row of dayTrips) {
        if (existingIds.has(row.id)) continue;
        const rt = one(row.routes);
        if (!rt?.start_point || !rt?.end_point) continue;
        const leg = matchCorridorLeg({
          routeOrigin: rt.start_point,
          routeDestination: rt.end_point,
          searchFrom: from,
          searchTo: to,
        });
        if (!leg) continue;
        const bus = one(row.buses);
        const capObj = one(bus?.bus_capacities);
        const vendor = one(row.vendors);
        const totalDur = Math.max(30, Math.round((new Date(row.arrival_at) - new Date(row.departure_at)) / 60000));
        const segDur = Math.max(20, Math.round(totalDur * leg.ratio) + leg.dwellMin);
        const segFare = Math.max(50, Math.round(Number(row.fare) * leg.ratio));
        const delayMin = Number(row.dep_delay_min || 0) + Number(row.traffic_delay_min || 0);
        const depMs = new Date(row.departure_at).getTime() + Number(row.dep_delay_min || 0) * 60000;
        const arrMs = depMs + segDur * 60000;

        const takenItems = unwrap(await db().from('booking_items').select('id').eq('trip_id', row.id).in('status', ['HELD', 'CONFIRMED']));
        const avail = Math.max(0, Number(capObj?.capacity_value || 40) - takenItems.length);

        priced.push({
          trip_id: row.id,
          origin: rt.start_point,
          destination: rt.end_point,
          operator_name: vendor?.company_name || 'Operator',
          bus_name: bus?.name || 'Coach',
          bus_code: bus?.code || '',
          bus_type: bus?.bus_type || 'AC_ECONOMY',
          seat_kind: capObj?.seat_layout_json?.kind || 'SEAT',
          image_url: bus?.image_url || null,
          amenities: bus?.amenities || [],
          departure_at: new Date(depMs).toISOString(),
          scheduled_departure_at: row.departure_at,
          arrival_at: new Date(arrMs).toISOString(),
          duration_min: segDur,
          delay_min: delayMin,
          fare: segFare,
          full_fare: Number(row.fare),
          segment_km: leg.km,
          available_seats: avail,
          via: true,
          board_at: leg.boardAt,
          drop_at: leg.dropAt,
          boarding_points: leg.stops.slice(0, -1),
          dropping_points: leg.stops.slice(1),
          rating_count: 0,
        });
        existingIds.add(row.id);
      }
    } catch (error) {
      console.warn('Corridor auto-via fallback unavailable', error.message);
    }

    const all = [...trips, ...priced];

    // Detect operator fare offers (published trip fare below the route's approved ceiling fare).
    const approvedByTrip = new Map();
    if (all.length) {
      try {
        const permRows = unwrap(await db().from('trips')
          .select('id,route_permissions(approved_fare)')
          .in('id', all.map((t) => t.trip_id)));
        for (const r of permRows) {
          const perm = one(r.route_permissions);
          if (perm?.approved_fare != null) approvedByTrip.set(r.id, Number(perm.approved_fare));
        }
      } catch (error) {
        console.warn('Offer lookup unavailable', error.message);
      }
    }

    // Active platform promo offers (coupons) passengers can use at checkout.
    let offers = [];
    try {
      const coupons = unwrap(await db().from('coupons')
        .select('code,discount_value,is_percentage,min_amount,max_discount,expiration_date')
        .eq('status', 'ACTIVE')
        .gt('expiration_date', new Date().toISOString())
        .order('discount_value', { ascending: false })
        .limit(4));
      offers = coupons.map((c) => ({
        code: c.code,
        discountValue: Number(c.discount_value),
        isPercentage: Boolean(c.is_percentage),
        minAmount: Number(c.min_amount || 0),
        maxDiscount: c.max_discount != null ? Number(c.max_discount) : null,
        expiresAt: c.expiration_date,
      }));
    } catch (error) {
      offers = [];
      console.warn('Coupons lookup unavailable', error.message);
    }

    const avgDuration = all.length
      ? Math.round(all.reduce((s, t) => s + Number(t.duration_min || 300), 0) / all.length)
      : 300;
    const trafficAdvisory = buildTrafficAdvisory({
      origin: from,
      destination: to,
      date,
      avgDurationMin: avgDuration,
    });

    const enriched = all.map((t) => {
      const approved = approvedByTrip.get(t.trip_id);
      const baseFare = t.via && t.full_fare ? Number(t.full_fare) : Number(t.fare);
      let hasOffer = false;
      let offerPct = 0;
      let offerSaving = 0;
      let regularFare = null;
      if (approved && baseFare < approved) {
        const ratio = t.via && t.full_fare ? Number(t.fare) / Number(t.full_fare) : 1;
        regularFare = Math.round(approved * ratio);
        offerSaving = Math.max(0, Math.round(regularFare - Number(t.fare)));
        offerPct = Math.round(((approved - baseFare) / approved) * 100);
        hasOffer = offerPct >= 1 && offerSaving >= 1;
      }
      const traffic = forecastTrafficAt({
        origin: from,
        destination: to,
        departureAt: t.departure_at,
        durationMin: t.duration_min,
        lengthKm: trafficAdvisory.distanceKm,
      });
      return {
        ...t,
        amenity_count: Array.isArray(t.amenities) ? t.amenities.length : 0,
        has_offer: hasOffer,
        offer_pct: hasOffer ? offerPct : 0,
        offer_saving: hasOffer ? offerSaving : 0,
        regular_fare: hasOffer ? regularFare : null,
        traffic,
      };
    });

    const bestTrafficScore = enriched.length ? Math.max(...enriched.map((t) => t.traffic.score)) : 0;

    // Cheapest / fastest / offer / most_amenities badges and how much each option saves against the dearest one.
    const ranked = new Map(rankOptions(enriched.map((t) => ({
      id: t.trip_id,
      fare: Number(t.fare),
      duration_min: t.duration_min,
      has_offer: t.has_offer,
      amenity_count: t.amenity_count,
    }))).map((o) => [o.id, o]));

    const result = enriched
      .map((t) => {
        const extra = enriched.length > 1 && t.traffic.score === bestTrafficScore && t.traffic.level !== 'heavy' ? ['best_traffic'] : [];
        return {
          ...t,
          badges: [...(ranked.get(t.trip_id)?.badges || []), ...extra],
          saving: ranked.get(t.trip_id)?.saving || 0,
        };
      })
      .sort(compareRecommended);

    return { trips: result, offers, trafficAdvisory };
  },
});
