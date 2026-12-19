import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useMemo, useState } from 'react';
import { ArrowRight, MapPin, Navigation, RotateCcw } from 'lucide-react';
import { planMapJourney } from '../../lib/map/nearbyStop.js';
import { lookupPlace } from '../../lib/map/places.js';
import { dhakaToday } from '../../lib/format.js';

const MapStopFinderCanvas = dynamic(() => import('./MapStopFinderCanvas.jsx'), { ssr: false });

export default function MapStopFinder({ initialFrom, initialTo, date, onSelectStops }) {
  const router = useRouter();
  const [pickup, setPickup] = useState(() => (initialFrom ? lookupPlace(initialFrom) : null));
  const [drop, setDrop] = useState(() => (initialTo ? lookupPlace(initialTo) : null));
  const [mode, setMode] = useState(() => (initialFrom && !initialTo ? 'drop' : 'pickup'));

  const plan = useMemo(() => (pickup || drop ? planMapJourney(pickup, drop) : null), [pickup, drop]);

  function handlePick(pt) {
    if (mode === 'pickup') {
      setPickup(pt);
      setMode('drop');
    } else {
      setDrop(pt);
      setMode('pickup');
    }
  }

  function applyStops() {
    if (!plan?.board || !plan?.drop) return;
    if (onSelectStops) {
      onSelectStops(plan.board.city, plan.drop.city);
    } else {
      router.push({ pathname: '/search', query: { from: plan.board.city, to: plan.drop.city, date: date || dhakaToday() } });
    }
  }

  return (
    <section className="card card-pad stack finder-card" aria-label="Find nearby boarding and dropping stops on the map">
      <div className="row-between finder-head">
        <div className="stack-xs">
          <div className="row">
            <span className="advisor-icon" aria-hidden="true"><MapPin size={16} /></span>
            <strong>Map-based stop &amp; bus finder</strong>
          </div>
          <p className="muted small">Click your pickup area (A) and destination area (B) on the map to find the closest boarding stop, dropping stop, local transfer time, and available buses.</p>
        </div>
        <div className="row finder-mode-row">
          <button
            type="button"
            className={`chip chip-sm${mode === 'pickup' ? ' finder-chip-a' : ''}`}
            aria-pressed={mode === 'pickup'}
            onClick={() => setMode('pickup')}
          >
            <Navigation size={13} aria-hidden="true" /> Set pickup (A)
          </button>
          <button
            type="button"
            className={`chip chip-sm${mode === 'drop' ? ' finder-chip-b' : ''}`}
            aria-pressed={mode === 'drop'}
            onClick={() => setMode('drop')}
          >
            <MapPin size={13} aria-hidden="true" /> Set drop-off (B)
          </button>
          {(pickup || drop) && (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => { setPickup(null); setDrop(null); setMode('pickup'); }}>
              <RotateCcw size={13} aria-hidden="true" /> Reset
            </button>
          )}
        </div>
      </div>

      <MapStopFinderCanvas pickup={pickup} drop={drop} plan={plan} mode={mode} onPick={handlePick} />

      <div className="finder-summary-grid">
        <div className="finder-stop-box">
          <span className="small muted">Nearest boarding stop (from A)</span>
          {plan?.board ? (
            <>
              <strong>{plan.board.terminal}</strong>
              <span className="small muted">{plan.board.city} · {plan.board.roadKm} km away (~{plan.board.transferMin} min local transfer)</span>
            </>
          ) : (
            <span className="small muted">Click on the map to choose pickup area A.</span>
          )}
        </div>
        <div className="finder-stop-box">
          <span className="small muted">Nearest dropping stop (to B)</span>
          {plan?.drop ? (
            <>
              <strong>{plan.drop.terminal}</strong>
              <span className="small muted">{plan.drop.city} · {plan.drop.roadKm} km to destination (~{plan.drop.transferMin} min transfer)</span>
            </>
          ) : (
            <span className="small muted">Click on the map to choose destination area B.</span>
          )}
        </div>
        <div className="finder-action-box">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!plan?.board || !plan?.drop}
            onClick={applyStops}
          >
            <span>Find buses &amp; offers</span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
