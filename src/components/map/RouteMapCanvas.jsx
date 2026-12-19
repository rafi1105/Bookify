import { useEffect, useRef } from 'react';
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from '../../lib/map/config.js';
import { PIN_SVG } from './icons.js';

// Road map for passenger search: draws the shortest driving road between the searched cities
// plus any longer parent bus corridors ("via" routes) so passengers can compare paths visually.
export default function RouteMapCanvas({ road, corridors = [], selectedKey = '' }) {
  const box = useRef(null);
  useEffect(() => {
    let map = null;
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !box.current) return;
      map = L.map(box.current, { scrollWheelZoom: false });
      L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: TILE_MAX_ZOOM }).addTo(map);

      const boundsGroup = L.featureGroup().addTo(map);

      // Draw longer "via" bus corridors underneath the searched shortest road path.
      const viaCorridors = corridors.filter((c) => c.isVia && c.originPoint && c.destPoint);
      for (const c of viaCorridors) {
        const active = !selectedKey || selectedKey === c.key;
        const pts = [
          c.originPoint,
          road.waypoints[0].point,
          road.waypoints[road.waypoints.length - 1].point,
          c.destPoint,
        ];
        const viaLine = L.polyline(pts, {
          color: c.color,
          weight: selectedKey === c.key ? 5 : 3,
          opacity: active ? 0.8 : 0.2,
          dashArray: '8 7',
        }).addTo(boundsGroup);
        viaLine.bindTooltip(`${c.label} · from ৳${c.cheapestFare.toLocaleString('en-BD')}`, { sticky: true });

        [
          { pt: c.originPoint, name: `${c.origin} (${c.label})` },
          { pt: c.destPoint, name: `${c.destination} (${c.label})` },
        ].forEach((stop) => {
          L.circleMarker(stop.pt, {
            radius: selectedKey === c.key ? 6 : 4,
            color: '#fff',
            weight: 2,
            fillColor: c.color,
            fillOpacity: active ? 0.95 : 0.25,
          }).bindTooltip(stop.name, { direction: 'top' }).addTo(boundsGroup);
        });
      }

      // Highlight the shortest road stretch between the passenger's From and To cities.
      L.polyline(road.coords, { color: '#ffffff', weight: 9, opacity: 0.9 }).addTo(boundsGroup);
      L.polyline(road.coords, {
        color: '#0a7d55',
        weight: 5,
        opacity: selectedKey && viaCorridors.some((c) => c.key === selectedKey) ? 0.65 : 0.95,
        dashArray: road.source === 'STRAIGHT' ? '6 8' : null,
      }).addTo(boundsGroup);

      const ends = [road.waypoints[0], road.waypoints[road.waypoints.length - 1]];
      ends.forEach((w, i) => {
        const icon = L.divIcon({ className: 'route-end-wrap', iconSize: [28, 28], iconAnchor: [14, 26], html: `<div class="route-end route-end-${i ? 'to' : 'from'}">${PIN_SVG}</div>` });
        L.marker(w.point, { icon, title: w.name }).bindTooltip(w.name, { permanent: true, direction: 'top', offset: [0, -24], className: 'route-end-label' }).addTo(boundsGroup);
      });

      map.fitBounds(boundsGroup.getBounds(), { padding: [34, 34] });
    })();
    return () => { cancelled = true; map?.remove(); };
  }, [road, corridors, selectedKey]);
  return <div ref={box} className="route-map-canvas" role="img" aria-label={`Road from ${road.waypoints[0]?.name} to ${road.waypoints[road.waypoints.length - 1]?.name}`} />;
}
