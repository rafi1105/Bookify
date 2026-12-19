import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, MapPinned, Maximize2, Minimize2, Minus } from 'lucide-react';
import { BusTracker } from '../../lib/map/movement.js';
import { TRAFFIC_SIMULATION } from '../../lib/map/config.js';
import { useLiveFeed } from '../../lib/map/useLiveFeed.js';

const MapCanvas = dynamic(() => import('./MapCanvas.jsx'), { ssr: false });

// Persistent mini live map dock shown on every Operator and Admin tab (except the full Live Map page itself).
// Modes: 'min' (compact pill), 'mini' (bottom-left picture-in-picture box), 'full' (full-screen analysis overlay).
export default function MiniLiveMapDock({ liveMapHref = '/operator/live-map' }) {
  const { pathname } = useRouter();
  const isFullPage = pathname === '/operator/live-map' || pathname === '/admin/live-map';
  const [mode, setMode] = useState('mini');
  const [selectedId, setSelectedId] = useState(null);
  const [counts, setCounts] = useState({ running: 0, late: 0 });
  const hidden = useMemo(() => new Set(), []);
  const trackerRef = useRef(null);
  if (!trackerRef.current) trackerRef.current = new BusTracker({ jams: TRAFFIC_SIMULATION });
  const lastReport = useRef(0);

  const feed = useLiveFeed({
    onFixes: (fixes) => {
      for (const f of fixes || []) trackerRef.current?.fix(f.bus_id, { lat: f.lat, lng: f.lng, speedKmh: f.speed_kmh, heading: f.heading, at: f.recorded_at });
    },
  });

  useEffect(() => {
    if (feed.data?.buses) {
      trackerRef.current?.sync(feed.data.buses, feed.data.roads || {});
    }
  }, [feed.data]);

  useEffect(() => {
    if (mode !== 'full') return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setMode('mini'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  if (isFullPage) return null;

  const onFrame = (frame) => {
    const now = Date.now();
    if (now - lastReport.current < 1200) return;
    lastReport.current = now;
    const running = frame.length;
    const late = frame.filter((f) => f.punctuality?.status === 'LATE' || f.punctuality?.status === 'VERY_LATE').length;
    setCounts((prev) => (prev.running === running && prev.late === late ? prev : { running, late }));
  };

  if (mode === 'min') {
    return (
      <button
        type="button"
        className="mini-map-pill"
        onClick={() => setMode('mini')}
        aria-label="Open mini live map"
      >
        <MapPinned size={16} aria-hidden="true" />
        <span>Live map</span>
        <span className="mini-map-stat">{counts.running} live</span>
        {counts.late > 0 && <span className="mini-map-stat-late">{counts.late} late</span>}
      </button>
    );
  }

  return (
    <aside
      className={`mini-map-dock${mode === 'full' ? ' mini-map-full' : ''}`}
      aria-label="Mini live fleet map"
    >
      <header className="mini-map-head">
        <div className="mini-map-title-wrap">
          <span className={`mini-map-dot${feed.mode === 'live' ? ' is-live' : ''}`} aria-hidden="true" />
          <strong className="mini-map-title">Live map</strong>
          <span className="mini-map-badge">{counts.running} on road</span>
          {counts.late > 0 && <span className="mini-map-badge is-late">{counts.late} late</span>}
        </div>
        <div className="mini-map-actions">
          <Link href={liveMapHref} className="mini-map-btn" title="Open full live map page" aria-label="Open full live map page">
            <ExternalLink size={14} />
          </Link>
          <button
            type="button"
            className="mini-map-btn"
            title={mode === 'full' ? 'Exit full screen (Esc)' : 'Expand full screen'}
            aria-label={mode === 'full' ? 'Exit full screen map' : 'Expand full screen map'}
            onClick={() => setMode((m) => (m === 'full' ? 'mini' : 'full'))}
          >
            {mode === 'full' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            type="button"
            className="mini-map-btn"
            title="Minimize map"
            aria-label="Minimize map"
            onClick={() => setMode('min')}
          >
            <Minus size={14} />
          </button>
        </div>
      </header>
      <div className="mini-map-body">
        {feed.data ? (
          <MapCanvas
            key={mode}
            data={feed.data}
            tracker={trackerRef.current}
            hidden={hidden}
            selectedId={selectedId}
            onSelect={setSelectedId}
            placing={false}
            onFrame={onFrame}
          />
        ) : (
          <div className="mini-map-loading small muted">Loading live fleet map…</div>
        )}
      </div>
    </aside>
  );
}
