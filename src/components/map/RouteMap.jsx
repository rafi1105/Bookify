import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowRight, Map as MapIcon, Navigation } from 'lucide-react';
import { Badge, Skeleton } from '../ui.jsx';
import { useApi } from '../../lib/useApi.js';
import { buildCorridorComparison } from '../../lib/routeCompare.js';
import { formatBDT, formatDuration } from '../../lib/format.js';

const RouteMapCanvas = dynamic(() => import('./RouteMapCanvas.jsx'), { ssr: false, loading: () => <div className="route-map-canvas"><Skeleton lines={2} /></div> });

const SOURCE = {
  ORS: 'Shortest driving route from OpenRouteService',
  OSRM: 'Shortest driving route from OSRM',
  STRAIGHT: 'Approximate line: road routing is unavailable right now',
};

// Road route between the searched cities, shown above the results, with interactive comparison
// of direct vs. longer ("via") bus corridors highlighting the shortest journey and lowest fare.
export default function RouteMap({ from, to, viaCount = 0, trips = [] }) {
  const [open, setOpen] = useState(true);
  const [selectedKey, setSelectedKey] = useState('');
  const { loading, error, data } = useApi(`/api/directions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { auth: false });
  const corridors = useMemo(
    () => buildCorridorComparison({ from, to, trips, roadDistanceKm: data?.road?.distanceKm || null }),
    [from, to, trips, data],
  );
  if (error) return null;
  const cheapest = corridors.find((c) => c.isCheapest);
  const shortest = corridors.find((c) => c.isShortest);

  return (
    <section className="card route-map" aria-label="Route map">
      <div className="route-map-head row-between">
        <div className="row"><Navigation size={16} aria-hidden="true" />
          {loading ? <span className="muted small">Finding the road…</span> : (
            <span>
              <strong>{from} → {to}</strong>{' '}
              <span className="muted small">
                · {data.road.distanceKm} km by road · about {formatDuration(data.road.durationMin)} driving
                {viaCount ? ` · ${viaCount} coach${viaCount === 1 ? '' : 'es'} on longer routes pass through ${to}` : ''}
              </span>
            </span>
          )}
        </div>
        <button type="button" className="btn btn-ghost btn-small" aria-expanded={open} onClick={() => setOpen(!open)}>
          <MapIcon size={14} aria-hidden="true" /> {open ? 'Hide map' : 'Show map'}
        </button>
      </div>

      {open && !loading && (
        <>
          <RouteMapCanvas road={data.road} corridors={corridors} selectedKey={selectedKey} />

          {corridors.length > 0 && (
            <div className="corridor-compare" aria-label="Compare bus paths and fares">
              <div className="row-between corridor-compare-head">
                <strong className="small">Compare bus paths ({corridors.length} corridor{corridors.length === 1 ? '' : 's'})</strong>
                <span className="muted small">
                  {cheapest && shortest && cheapest.key === shortest.key
                    ? `Best pick: ${cheapest.label} (${formatBDT(cheapest.cheapestFare)}, ${formatDuration(cheapest.shortestDurationMin)})`
                    : `${shortest ? `Shortest: ${shortest.label}` : ''}${shortest && cheapest ? ' · ' : ''}${cheapest ? `Cheapest: ${cheapest.label}` : ''}`}
                </span>
              </div>
              <div className="corridor-grid">
                {corridors.map((c) => {
                  const active = selectedKey === c.key;
                  return (
                    <div
                      key={c.key}
                      className={`corridor-card${active ? ' is-selected' : ''}${c.isBestBoth ? ' is-best' : ''}`}
                    >
                      <button
                        type="button"
                        className="corridor-card-btn"
                        aria-pressed={active}
                        onClick={() => setSelectedKey(active ? '' : c.key)}
                      >
                        <div className="row-between">
                          <span className="row small">
                            <span className={`swatch corridor-swatch-${c.isVia ? 'via' : 'direct'}`} aria-hidden="true" />
                            <strong>{c.label}</strong>
                          </span>
                          <span className="small muted">{c.isVia ? 'Via bus' : 'Direct'}</span>
                        </div>
                        <div className="row-between small">
                          <strong>From {formatBDT(c.cheapestFare)}</strong>
                          <span className="muted">{formatDuration(c.shortestDurationMin)}{c.segmentKm ? ` · ~${c.segmentKm} km` : ''}</span>
                        </div>
                        <div className="corridor-badges">
                          {c.isBestBoth && <Badge tone="ok">Shortest &amp; cheapest</Badge>}
                          {!c.isBestBoth && c.isShortest && <Badge tone="info">Shortest journey</Badge>}
                          {!c.isBestBoth && c.isCheapest && <Badge tone="ok">Lowest fare</Badge>}
                          <span className="muted small">{c.tripCount} bus{c.tripCount === 1 ? '' : 'es'}</span>
                        </div>
                      </button>
                      {c.bestFareTripId && (
                        <Link href={`/trips/${c.bestFareTripId}`} className="corridor-select-link small">
                          Book best <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <p className="muted small route-map-foot">
            {SOURCE[data.road.source]}. Dashed lines show longer buses passing through {from} → {to}. Click any corridor above to highlight it on the map.
          </p>
        </>
      )}
    </section>
  );
}
