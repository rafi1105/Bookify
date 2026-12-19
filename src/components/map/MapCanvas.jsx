import { useEffect, useRef } from 'react';
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL, BANGLADESH_CENTER, TRAFFIC_SIMULATION } from '../../lib/map/config.js';
import { jamsAt, JAM_LEVEL } from '../../lib/map/trafficSim.js';
import { measure, slice } from '../../lib/map/geo.js';
import { simNowMs } from '../../lib/sim.js';
import { formatDateTime } from '../../lib/format.js';
import { COACH_PARKED_SVG, COACH_TOP_SVG, HALT_SVG, INCIDENT, STOP_FLAG_SVG } from './icons.js';
import { uniqueTerminals } from '../../lib/map/terminals.js';

const TRAFFIC_COLOR = { heavy: '#dc2626', moderate: '#f59e0b' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The Leaflet map of the live tracking page. Leaflet is loaded in the browser only. Buses are moved
// every animation frame from the tracker (GPS or simulation); React only re-renders the side panel.
export default function MapCanvas({ data, tracker, hidden, selectedId, onSelect, placing, onPlace, onResolve, onFrame }) {
  const box = useRef(null);
  const ctx = useRef(null);
  const props = useRef({});
  props.current = { data, hidden, selectedId, onSelect, placing, onPlace, onResolve, onFrame };

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let trafficTimer = 0;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !box.current) return;
      const map = L.map(box.current, { zoomControl: true, preferCanvas: false }).setView(BANGLADESH_CENTER, 7);
      L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: TILE_MAX_ZOOM }).addTo(map);
      const c = {
        L, map, roads: L.layerGroup().addTo(map), traffic: L.layerGroup().addTo(map), focus: L.layerGroup().addTo(map),
        incidents: L.layerGroup().addTo(map), parked: L.layerGroup().addTo(map), buses: L.layerGroup().addTo(map),
        markers: new Map(), parkedMarkers: new Map(), terminalMarkers: new Map(), fitted: false,
      };
      ctx.current = c;
      const syncZoomClass = () => {
        const container = map.getContainer();
        if (!container) return;
        const z = map.getZoom();
        container.classList.toggle('map-zoom-near', z >= 10);
        container.classList.toggle('map-zoom-far', z < 10);
      };
      syncZoomClass();
      map.on('zoomend', syncZoomClass);
      map.on('click', (e) => { if (props.current.placing) props.current.onPlace([e.latlng.lat, e.latlng.lng]); });
      drawStatic();
      drawTraffic();
      drawParked();
      trafficTimer = setInterval(drawTraffic, 3000);
      let last = 0;
      const loop = (t) => {
        raf = requestAnimationFrame(loop);
        if (t - last < 50) return;
        last = t;
        moveBuses();
      };
      raf = requestAnimationFrame(loop);
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      clearInterval(trafficTimer);
      ctx.current?.map.remove();
      ctx.current = null;
    };
  }, []);

  function moveBuses() {
    const c = ctx.current;
    if (!c) return;
    const { hidden: hide, selectedId: sel, onFrame: report } = props.current;
    const frame = tracker.frame(simNowMs());
    report?.(frame);
    const seen = new Set();
    for (const f of frame) {
      if (hide.has(f.bus.operator_id)) continue;
      seen.add(f.id);
      let m = c.markers.get(f.id);
      const halted = f.punctuality.status === 'STOPPED';
      const isProxy = Boolean(f.bus.proxy);
      const cls = `bus-pin${halted ? ' bus-pin-halted' : ''}${isProxy ? ' bus-pin-proxy' : ''}${f.source === 'GPS' ? ' bus-pin-gps' : ''}${f.id === sel ? ' bus-pin-selected' : ''}${f.punctuality.status === 'VERY_LATE' ? ' bus-pin-late' : ''}`;
      if (!m) {
        const icon = c.L.divIcon({ className: 'bus-pin-wrap', iconSize: [42, 42], iconAnchor: [21, 21],
          html: `<div class="${cls}"><span class="coach-rotator">${halted ? HALT_SVG : COACH_TOP_SVG}</span><span class="bus-pin-label">${isProxy ? 'PROXY · ' : ''}${esc(f.bus.code)}</span></div>` });
        m = c.L.marker(f.point, { icon, keyboard: true, title: `${f.bus.code} ${f.bus.name}`, riseOnHover: true }).addTo(c.buses);
        m.on('click', () => props.current.onSelect(f.id));
        m.bindTooltip('', { direction: 'top', offset: [0, -18] });
        m.state = {};
        c.markers.set(f.id, m);
      }
      m.setLatLng(f.point);
      const el = m.getElement();
      const pin = el?.firstElementChild;
      if (pin) {
        if (m.state.cls !== cls) { pin.className = cls; pin.querySelector('.coach-rotator').innerHTML = halted ? HALT_SVG : COACH_TOP_SVG; m.state.cls = cls; }
        if (m.state.color !== f.bus.color) { pin.style.setProperty('--bus-color', f.bus.color); m.state.color = f.bus.color; }
        pin.style.setProperty('--heading', `${Math.round(f.heading)}deg`);
      }
      m.setZIndexOffset(f.id === sel ? 1000 : 0);
      const stopLine = f.stoppedAt ? `<br>Waiting at ${esc(f.stoppedAt)} stop (${f.dwellLeftMin}m left)` : '';
      const proxyLine = f.bus.proxy ? `<br><strong>PROXY RESCUE</strong> for ${esc(f.bus.proxy.originalBusCode || f.bus.proxy.originalBusName || 'delayed bus')} (single trip)` : '';
      const tip = `<strong>${esc(f.bus.code)}</strong> · ${esc(f.bus.operator || '')}<br>${f.speedKmh} km/h · ${esc(f.punctuality.label)}${stopLine}${proxyLine}`;
      if (m.state.tip !== tip) { m.setTooltipContent(tip); m.state.tip = tip; }
    }
    for (const [id, m] of c.markers) if (!seen.has(id)) { m.remove(); c.markers.delete(id); }
  }

  function drawParked() {
    const c = ctx.current;
    const d = props.current.data;
    if (!c || !d) return;
    if (!c.terminalMarkers) c.terminalMarkers = new Map();
    if (!c.parkedMarkers) c.parkedMarkers = new Map();
    if (!c.parked) c.parked = c.L.layerGroup().addTo(c.map);
    const hide = props.current.hidden;
    const allBuses = d.buses || [];
    const visibleParked = allBuses.filter((b) => b.parked && !hide.has(b.operator_id));

    // Update terminal markers in place so hovering never destroys an active DOM node.
    const seenTerms = new Set();
    for (const term of uniqueTerminals(visibleParked)) {
      seenTerms.add(term.name);
      const html = `<div class="terminal-pin"><span class="terminal-pin-badge">P</span><span class="terminal-pin-label">${esc(term.short)} (${term.count})</span></div>`;
      const tip = `<strong>${esc(term.name)}</strong><br>${term.count} parked bus${term.count === 1 ? '' : 'es'}`;
      let tm = c.terminalMarkers.get(term.name);
      if (!tm) {
        const tIcon = c.L.divIcon({ className: 'terminal-pin-wrap', iconSize: [28, 28], iconAnchor: [14, 14], html });
        tm = c.L.marker(term.point, { icon: tIcon, zIndexOffset: -50, title: term.name })
          .bindTooltip(tip, { direction: 'top', offset: [0, -22], interactive: false })
          .addTo(c.parked);
        tm.state = { html, tip };
        c.terminalMarkers.set(term.name, tm);
      } else {
        tm.setLatLng(term.point);
        if (tm.state.tip !== tip) { tm.setTooltipContent(tip); tm.state.tip = tip; }
        if (tm.state.html !== html) {
          tm.setIcon(c.L.divIcon({ className: 'terminal-pin-wrap', iconSize: [28, 28], iconAnchor: [14, 14], html }));
          tm.state.html = html;
        }
      }
    }
    for (const [key, tm] of c.terminalMarkers) if (!seenTerms.has(key)) { tm.remove(); c.terminalMarkers.delete(key); }

    // Update parked bus markers in place so hovering stays rock-solid.
    const seenParked = new Set();
    for (const b of visibleParked) {
      seenParked.add(b.id);
      const pCls = b.parked.untowed
        ? 'coach-parked coach-parked-alert'
        : b.parked.onBreak
          ? 'coach-parked coach-parked-break'
          : 'coach-parked';
      const statusText = b.parked.untowed
        ? `${b.condition === 'ACCIDENT' ? 'Accident' : 'Breakdown'} — waiting to be towed`
        : b.parked.onBreak
          ? 'On turnaround break'
          : b.status === 'OFF_DUTY'
            ? 'Off duty (parked)'
            : 'Parked at terminal';
      const html = `<div class="${pCls}"><span class="coach-parked-svg">${b.parked.untowed ? HALT_SVG : COACH_PARKED_SVG}</span><span class="bus-pin-label parked-label">${esc(b.code)}</span></div>`;
      const noteLine = b.condition_note ? `<br>Report: ${esc(b.condition_note)}` : '';
      const tip = `<strong>${esc(b.code)}</strong> · ${esc(b.name)}<br>${esc(statusText)} · ${esc(b.parked.location)}${noteLine}`;

      let pm = c.parkedMarkers.get(b.id);
      if (!pm) {
        const icon = c.L.divIcon({ className: 'bus-pin-wrap', iconSize: [40, 26], iconAnchor: [20, 13], html });
        pm = c.L.marker(b.parked.point, {
          icon,
          zIndexOffset: b.parked.untowed ? 2000 : -100,
          title: `${b.code} ${b.name} (${statusText})`,
        }).addTo(c.parked);
        pm.on('click', () => {
          props.current.onSelect(b.id);
          c.map.setView(b.parked.point, Math.max(c.map.getZoom(), 14), { animate: true });
        });
        pm.bindTooltip(tip, { direction: 'top', offset: [0, -22], interactive: false });
        pm.state = { pCls, tip, lat: b.parked.point[0], lng: b.parked.point[1] };
        c.parkedMarkers.set(b.id, pm);
      } else {
        if (pm.state.lat !== b.parked.point[0] || pm.state.lng !== b.parked.point[1]) {
          pm.setLatLng(b.parked.point);
          pm.state.lat = b.parked.point[0];
          pm.state.lng = b.parked.point[1];
        }
        if (pm.state.tip !== tip) { pm.setTooltipContent(tip); pm.state.tip = tip; }
        const el = pm.getElement()?.firstElementChild;
        if (el && pm.state.pCls !== pCls) { el.className = pCls; pm.state.pCls = pCls; }
      }
    }
    for (const [id, pm] of c.parkedMarkers) if (!seenParked.has(id)) { pm.remove(); c.parkedMarkers.delete(id); }
  }

  function drawTraffic() {
    const c = ctx.current;
    const d = props.current.data;
    if (!c || !d) return;
    c.traffic.clearLayers();
    const now = simNowMs();
    if (TRAFFIC_SIMULATION) {
      for (const [key, road] of Object.entries(d.roads || {})) {
        const line = c.lines?.get(key) || measure(road.coords);
        for (const j of jamsAt(key, line.length, now)) {
          const coords = slice(line, j.fromKm, j.toKm);
          if (coords.length < 2) continue;
          c.L.polyline(coords, { color: TRAFFIC_COLOR[j.level], weight: 8, opacity: 0.85, lineCap: 'round', className: `traffic-line traffic-${j.level}` })
            .bindTooltip(`${JAM_LEVEL[j.level].label} for ${(j.toKm - j.fromKm).toFixed(1)} km · simulated`, { sticky: true }).addTo(c.traffic);
        }
      }
    }
    for (const s of d.gpsTraffic || []) {
      c.L.polyline(s.coords, { color: TRAFFIC_COLOR[s.level], weight: 8, opacity: 0.9, lineCap: 'round' })
        .bindTooltip(`${JAM_LEVEL[s.level].label} · buses measured ${s.speedKmh} km/h (GPS)`, { sticky: true }).addTo(c.traffic);
    }
  }

  function drawStatic() {
    const c = ctx.current;
    const d = props.current.data;
    if (!c || !d) return;
    c.roads.clearLayers();
    c.incidents.clearLayers();
    c.lines = new Map(Object.entries(d.roads || {}).map(([k, r]) => [k, measure(r.coords)]));
    const colorByRoad = new Map();
    const proxyRoads = new Set();
    for (const b of d.buses) {
      if (!b.roadKey || props.current.hidden.has(b.operator_id)) continue;
      if (b.proxy) proxyRoads.add(b.roadKey);
      const prev = colorByRoad.get(b.roadKey);
      colorByRoad.set(b.roadKey, prev === undefined || prev === b.color ? b.color : '#64748b');
    }
    const bounds = [];
    const seenStops = new Set();
    for (const [key, color] of colorByRoad) {
      const r = d.roads[key];
      const isProxyRoad = proxyRoads.has(key);
      c.L.polyline(r.coords, {
        color: isProxyRoad ? '#7c3aed' : color,
        weight: isProxyRoad ? 5 : 4,
        opacity: isProxyRoad ? 0.85 : 0.55,
        dashArray: isProxyRoad ? '8 6' : (r.source === 'STRAIGHT' ? '6 8' : null),
      })
        .bindTooltip(`${esc(r.waypoints?.[0]?.name)} → ${esc(r.waypoints?.[r.waypoints.length - 1]?.name)} · ${r.distanceKm} km${r.source === 'STRAIGHT' ? ' (straight line: road routing unavailable)' : ''}`, { sticky: true })
        .addTo(c.roads);
      // Draw intermediate district stoppages along the active road corridor.
      const wps = r.waypoints || [];
      for (let wi = 1; wi < wps.length - 1; wi += 1) {
        const wp = wps[wi];
        const sk = String(wp?.name || '').trim().toLowerCase();
        if (!sk || !wp.point || seenStops.has(sk)) continue;
        seenStops.add(sk);
        const sIcon = c.L.divIcon({
          className: 'stop-pin-wrap',
          iconSize: [22, 26],
          iconAnchor: [5, 24],
          html: `<div class="stop-flag"><span class="stop-flag-svg">${STOP_FLAG_SVG}</span><span class="stop-pin-label">${esc(wp.name)}</span></div>`,
        });
        c.L.marker(wp.point, { icon: sIcon, zIndexOffset: -150, title: `${wp.name} stop` })
          .bindTooltip(`<strong>${esc(wp.name)}</strong><br>Boarding &amp; dropping stop (~10 min)`, { direction: 'top', offset: [0, -14], interactive: false })
          .addTo(c.roads);
      }
      bounds.push(...r.coords);
    }
    for (const i of d.incidents || []) {
      const meta = INCIDENT[i.kind] || INCIDENT.OTHER;
      const icon = c.L.divIcon({ className: 'incident-wrap', iconSize: [28, 28], iconAnchor: [14, 14], html: `<div class="incident-pin incident-${i.kind.toLowerCase()}">${meta.svg}</div>` });
      const node = document.createElement('div');
      node.className = 'map-popup';
      node.innerHTML = `<strong>${esc(meta.label)}</strong><div class="small">${esc(i.note || 'No details given')}</div><div class="small muted">Reported by ${esc(i.reporter.toLowerCase())} · ${esc(formatDateTime(i.createdAt))}</div>`;
      if (i.canResolve) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'btn btn-secondary btn-small'; btn.textContent = 'Mark cleared';
        btn.addEventListener('click', () => props.current.onResolve(i.id));
        node.appendChild(btn);
      }
      c.L.marker([i.lat, i.lng], { icon, title: meta.label }).bindPopup(node).addTo(c.incidents);
    }
    if (!c.fitted && bounds.length) { c.map.fitBounds(bounds, { padding: [30, 30], maxZoom: 10 }); c.fitted = true; }
  }

  // Redraw roads, incidents and traffic when new data arrives or the operator filter changes.
  useEffect(() => { drawStatic(); drawTraffic(); drawParked(); }, [data, hidden]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlight and centre the selected bus's road.
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.focus.clearLayers();
    const bus = data?.buses.find((b) => b.id === selectedId);
    const road = bus?.roadKey && data.roads[bus.roadKey];
    if (road) {
      c.L.polyline(road.coords, { color: bus.color, weight: 7, opacity: 0.9 }).addTo(c.focus);
      const m = c.markers.get(selectedId);
      if (m) c.map.panTo(m.getLatLng(), { animate: true });
    }
  }, [selectedId, data]);

  useEffect(() => {
    const c = ctx.current;
    if (c) c.map.getContainer().classList.toggle('map-placing', Boolean(placing));
  }, [placing]);

  return <div ref={box} className="live-map-canvas" role="application" aria-label="Live map of buses" />;
}
