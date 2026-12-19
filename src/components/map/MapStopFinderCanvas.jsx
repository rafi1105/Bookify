import { useEffect, useRef } from 'react';
import { BANGLADESH_CENTER, TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from '../../lib/map/config.js';
import { STOP_FLAG_SVG } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default function MapStopFinderCanvas({ pickup, drop, plan, mode, onPick }) {
  const box = useRef(null);
  const ctx = useRef(null);
  const props = useRef({});
  props.current = { pickup, drop, plan, mode, onPick };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !box.current) return;
      const map = L.map(box.current, { zoomControl: true }).setView(BANGLADESH_CENTER, 7);
      L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: TILE_MAX_ZOOM }).addTo(map);
      const layer = L.layerGroup().addTo(map);
      map.on('click', (e) => props.current.onPick([e.latlng.lat, e.latlng.lng]));
      ctx.current = { L, map, layer };
      draw();
    })();
    return () => {
      cancelled = true;
      ctx.current?.map.remove();
      ctx.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function draw() {
    const c = ctx.current;
    if (!c) return;
    const { pickup: p, drop: d, plan: pl } = props.current;
    c.layer.clearLayers();
    const bounds = [];

    const pinIcon = (label, cls) =>
      c.L.divIcon({
        className: 'finder-pin-wrap',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        html: `<div class="finder-pin ${cls}">${esc(label)}</div>`,
      });

    const stopIcon = (name) =>
      c.L.divIcon({
        className: 'stop-pin-wrap',
        iconSize: [22, 26],
        iconAnchor: [5, 24],
        html: `<div class="stop-flag"><span class="stop-flag-svg">${STOP_FLAG_SVG}</span><span class="stop-pin-label">${esc(name)}</span></div>`,
      });

    if (p) {
      c.L.marker(p, { icon: pinIcon('A', 'finder-pin-a'), title: 'Your pickup point' })
        .bindTooltip('Your pickup location', { direction: 'top', offset: [0, -14], interactive: false })
        .addTo(c.layer);
      bounds.push(p);
    }
    if (d) {
      c.L.marker(d, { icon: pinIcon('B', 'finder-pin-b'), title: 'Your destination' })
        .bindTooltip('Your destination', { direction: 'top', offset: [0, -14], interactive: false })
        .addTo(c.layer);
      bounds.push(d);
    }

    if (pl?.board) {
      c.L.marker(pl.board.point, { icon: stopIcon(pl.board.short), zIndexOffset: 200 })
        .bindTooltip(`<strong>Board: ${esc(pl.board.terminal)}</strong><br>${pl.board.roadKm} km (~${pl.board.transferMin} min away)`, { direction: 'top', offset: [0, -18], interactive: false })
        .addTo(c.layer);
      bounds.push(pl.board.point);
      if (p) {
        c.L.polyline([p, pl.board.point], { color: '#0a7d55', weight: 3, dashArray: '6 6', opacity: 0.9 }).addTo(c.layer);
      }
    }
    if (pl?.drop) {
      c.L.marker(pl.drop.point, { icon: stopIcon(pl.drop.short), zIndexOffset: 200 })
        .bindTooltip(`<strong>Drop: ${esc(pl.drop.terminal)}</strong><br>${pl.drop.roadKm} km (~${pl.drop.transferMin} min to destination)`, { direction: 'top', offset: [0, -18], interactive: false })
        .addTo(c.layer);
      bounds.push(pl.drop.point);
      if (d) {
        c.L.polyline([pl.drop.point, d], { color: '#dc2626', weight: 3, dashArray: '6 6', opacity: 0.9 }).addTo(c.layer);
      }
    }
    if (pl?.board && pl?.drop) {
      c.L.polyline([pl.board.point, pl.drop.point], { color: '#1d4ed8', weight: 4, opacity: 0.85 }).addTo(c.layer);
    }
    if (bounds.length >= 2) {
      c.map.fitBounds(bounds, { padding: [46, 46], maxZoom: 12 });
    }
  }

  useEffect(() => { draw(); }, [pickup, drop, plan]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="finder-map-canvas" role="application" aria-label="Interactive map to pick pickup and drop-off locations" />;
}
