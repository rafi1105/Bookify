// Server loader for Proxy / Rescue Bus Swap history (stored in audit_logs as INCIDENT_BUS_SWAPPED).
// Each swap applies strictly to the swapped trip (single-trip scope), so the normal fleet sequence
// automatically resumes on subsequent trips.
import { db, unwrap } from './db.js';

export async function loadProxyHistory({ vendorId = null, limit = 100 } = {}) {
  const logs = unwrap(await db()
    .from('audit_logs')
    .select('id, actor_id, entity_id, details, created_at')
    .eq('action', 'INCIDENT_BUS_SWAPPED')
    .order('created_at', { ascending: false })
    .limit(limit));

  const tripIds = [...new Set((logs || []).map((l) => l.entity_id).filter(Boolean))];
  const tripRows = tripIds.length
    ? unwrap(await db().from('trips').select('id, vendor_id, status, departure_at, arrival_at, bus_id').in('id', tripIds))
    : [];
  const tripMap = new Map(tripRows.map((t) => [t.id, t]));

  const vendorIds = [...new Set([
    ...tripRows.map((t) => t.vendor_id),
    ...(logs || []).map((l) => l.details?.vendor_id),
  ].filter(Boolean))];
  const vendorRows = vendorIds.length
    ? unwrap(await db().from('vendors').select('id, company_name').in('id', vendorIds))
    : [];
  const vendorMap = new Map(vendorRows.map((v) => [v.id, v.company_name]));

  const items = (logs || [])
    .map((l) => {
      const d = l.details || {};
      const t = tripMap.get(l.entity_id) || null;
      const vid = t?.vendor_id || d.vendor_id || null;
      if (vendorId && vid !== vendorId) return null;
      const active = t && ['SCHEDULED', 'BOARDING', 'DELAYED', 'EN_ROUTE'].includes(t.status);
      return {
        id: l.id,
        tripId: l.entity_id,
        vendorId: vid,
        vendorName: vid ? (vendorMap.get(vid) || 'Operator') : 'Operator',
        createdAt: l.created_at,
        route: d.route || '—',
        origin: d.origin || null,
        destination: d.destination || null,
        departureAt: t?.departure_at || d.departure_at || null,
        arrivalAt: t?.arrival_at || null,
        tripStatus: t?.status || 'UNKNOWN',
        isActive: Boolean(active),
        scope: d.scope || 'SINGLE_TRIP',
        oldBus: {
          id: d.old_bus_id || null,
          code: d.old_bus_code || null,
          name: d.old_bus_name || 'Original bus',
          regNo: d.old_bus_reg || null,
        },
        newBus: {
          id: d.new_bus_id || null,
          code: d.new_bus_code || null,
          name: d.new_bus_name || 'Proxy bus',
          regNo: d.new_bus_reg || null,
        },
        deadheadFrom: d.deadhead_from || null,
        deadheadKm: d.deadhead_km != null ? Number(d.deadhead_km) : null,
        deadheadMin: d.deadhead_min != null ? Number(d.deadhead_min) : null,
      };
    })
    .filter(Boolean);

  return {
    items,
    summary: {
      total: items.length,
      activeCount: items.filter((i) => i.isActive).length,
      deadheadCount: items.filter((i) => i.deadheadKm > 0).length,
      totalDeadheadKm: Math.round(items.reduce((s, i) => s + (i.deadheadKm || 0), 0)),
    },
  };
}

// Fast lookup map of currently active proxy tripIds → metadata (for Live Map icon & dashed route).
export async function activeProxyByTrip() {
  const { items } = await loadProxyHistory({ limit: 80 });
  const map = new Map();
  for (const it of items) {
    if (it.isActive && it.tripId && !map.has(it.tripId)) {
      map.set(it.tripId, {
        originalBusCode: it.oldBus.code,
        originalBusName: it.oldBus.name,
        deadheadFrom: it.deadheadFrom,
        deadheadKm: it.deadheadKm,
        scope: it.scope,
      });
    }
  }
  return map;
}
