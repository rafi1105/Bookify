// Server loader for ALL Alert / Swap / Recovery / Route-duration logs stored in audit_logs.
// Powers both /operator/proxies and /admin/proxies so every operational action is fully traceable.
import { db, unwrap } from './db.js';

const ACTIONS = ['INCIDENT_BUS_SWAPPED', 'DELAY_BREAK_ABSORBED', 'ROUTE_DURATION_UPDATED'];

export async function loadProxyHistory({ vendorId = null, limit = 120 } = {}) {
  const logs = unwrap(await db()
    .from('audit_logs')
    .select('id, actor_id, action, entity_id, details, created_at')
    .in('action', ACTIONS)
    .order('created_at', { ascending: false })
    .limit(limit));

  const tripIds = [...new Set((logs || []).filter((l) => l.action !== 'ROUTE_DURATION_UPDATED').map((l) => l.entity_id).filter(Boolean))];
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
      if (vendorId && l.action === 'ROUTE_DURATION_UPDATED') return null;
      if (vendorId && vid !== vendorId) return null;
      const active = t && ['SCHEDULED', 'BOARDING', 'DELAYED', 'EN_ROUTE'].includes(t.status);
      return {
        id: l.id,
        action: l.action,
        tripId: l.entity_id,
        vendorId: vid,
        vendorName: vid ? (vendorMap.get(vid) || 'Operator') : 'All operators',
        createdAt: l.created_at,
        route: d.route || d.corridor || '—',
        origin: d.origin || null,
        destination: d.destination || null,
        departureAt: t?.departure_at || d.departure_at || null,
        arrivalAt: t?.arrival_at || null,
        tripStatus: t?.status || (l.action === 'ROUTE_DURATION_UPDATED' ? 'UPDATED' : 'UNKNOWN'),
        isActive: Boolean(active),
        scope: d.scope || (l.action === 'DELAY_BREAK_ABSORBED' ? 'BREAK_CUT' : l.action === 'ROUTE_DURATION_UPDATED' ? 'CORRIDOR' : 'SINGLE_TRIP'),
        absorbedMin: d.absorbed_min != null ? Number(d.absorbed_min) : null,
        previousDelayMin: d.previous_delay_min != null ? Number(d.previous_delay_min) : null,
        remainingDelayMin: d.remaining_delay_min != null ? Number(d.remaining_delay_min) : null,
        durationMin: d.duration_min != null ? Number(d.duration_min) : null,
        previousAvgMin: d.previous_avg_min != null ? Number(d.previous_avg_min) : null,
        oldBus: {
          id: d.old_bus_id || null,
          code: d.old_bus_code || null,
          name: d.old_bus_name || (l.action === 'DELAY_BREAK_ABSORBED' ? 'Break adjusted' : l.action === 'ROUTE_DURATION_UPDATED' ? 'Admin timetable' : 'Original bus'),
          regNo: d.old_bus_reg || null,
        },
        newBus: {
          id: d.new_bus_id || null,
          code: d.new_bus_code || null,
          name: d.new_bus_name || (l.action === 'DELAY_BREAK_ABSORBED' ? `-${d.absorbed_min || 0}m delay` : l.action === 'ROUTE_DURATION_UPDATED' ? `${d.duration_min || 0}m approved` : 'Proxy bus'),
          regNo: d.new_bus_reg || null,
        },
        deadheadFrom: d.deadhead_from || null,
        deadheadKm: d.deadhead_km != null ? Number(d.deadhead_km) : null,
        deadheadMin: d.deadhead_min != null ? Number(d.deadhead_min) : null,
      };
    })
    .filter(Boolean);

  const swaps = items.filter((i) => i.action === 'INCIDENT_BUS_SWAPPED');
  return {
    items,
    summary: {
      total: swaps.length,
      allActions: items.length,
      activeCount: swaps.filter((i) => i.isActive).length,
      breakCuts: items.filter((i) => i.action === 'DELAY_BREAK_ABSORBED').length,
      deadheadCount: swaps.filter((i) => i.deadheadKm > 0).length,
      totalDeadheadKm: Math.round(swaps.reduce((s, i) => s + (i.deadheadKm || 0), 0)),
    },
  };
}

// Fast lookup map of currently active proxy tripIds → metadata (for Live Map icon & dashed route).
export async function activeProxyByTrip() {
  const { items } = await loadProxyHistory({ limit: 80 });
  const map = new Map();
  for (const it of items) {
    if (it.action === 'INCIDENT_BUS_SWAPPED' && it.isActive && it.tripId && !map.has(it.tripId)) {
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
