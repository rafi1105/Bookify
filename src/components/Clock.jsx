import { useEffect, useRef, useState } from 'react';
import { Clock3, Pause, Play, RotateCcw } from 'lucide-react';
import { useNow, formatRemaining } from '../lib/useNow.js';
import { toggleSimPause, updateSim, useSim } from '../lib/sim.js';

const TZ = 'Asia/Dhaka';
const SPEED_PRESETS = [1, 2, 10, 30, 50, 60, 120];

// Live Bangladesh time (Asia/Dhaka) with full year, pause/play, and speed controls accessible to all users.
export function DhakaClock() {
  const { now, speed } = useNow() || { now: null, speed: 1 };
  const sim = useSim();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (now === null) return <span className="clock clock-empty" aria-hidden="true" />;
  const d = new Date(now);
  const paused = sim.paused || speed === 0;
  const time = d.toLocaleTimeString('en-US', {
    timeZone: TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const shortDate = d.toLocaleDateString('en-GB', {
    timeZone: TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const fullDate = d.toLocaleDateString('en-GB', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const fullTime = d.toLocaleTimeString('en-US', {
    timeZone: TZ,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  async function apply(fn) {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  }

  return (
    <div className="clock-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`clock clock-btn${paused ? ' is-paused' : ''}`}
        aria-expanded={open}
        aria-label="Simulation clock controls"
        title={`${fullDate}, ${fullTime} BST — click to pause or change speed`}
        onClick={() => setOpen((v) => !v)}
      >
        <Clock3 size={14} aria-hidden="true" />
        <span className="clock-time">{time}</span>
        <span className="clock-date">{shortDate}</span>
        {paused ? (
          <span className="sim-badge sim-badge-paused">Paused</span>
        ) : speed > 1 ? (
          <span className="sim-badge">{speed}x</span>
        ) : (
          <span className="sim-badge sim-badge-live">Live</span>
        )}
      </button>

      {open && (
        <div className="clock-popover card" role="dialog" aria-label="Simulation speed and time controls">
          <div className="row-between">
            <strong className="small">Simulation clock</strong>
            <button
              type="button"
              className="btn btn-secondary btn-small"
              disabled={busy}
              onClick={() => apply(() => toggleSimPause())}
            >
              {paused ? <><Play size={13} aria-hidden="true" /> Resume</> : <><Pause size={13} aria-hidden="true" /> Pause</>}
            </button>
          </div>
          <div className="clock-speeds" role="group" aria-label="Select speed">
            {SPEED_PRESETS.map((spd) => (
              <button
                key={spd}
                type="button"
                disabled={busy}
                className={`chip chip-sm${!paused && speed === spd ? ' is-active' : ''}`}
                aria-pressed={!paused && speed === spd}
                onClick={() => apply(() => updateSim({ speed: spd }))}
              >
                {spd === 1 ? '1x Real' : `${spd}x`}
              </button>
            ))}
          </div>
          <div className="clock-pop-foot">
            <span className="small muted">{fullDate} · {fullTime} BST</span>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              disabled={busy}
              onClick={() => apply(() => updateSim({ reset: true, speed: 1 }))}
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset to today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Time left until an instant, e.g. "Departs in 02h 14m 05s". Shows `doneLabel` once it passes.
export function Until({ at, prefix, doneLabel = 'now' }) {
  const { now } = useNow() || { now: null };
  if (now === null) return <span className="until">{prefix}</span>;
  const ms = new Date(at).getTime() - now;
  return <span className="until" role="timer">{prefix} {ms > 0 ? formatRemaining(ms) : doneLabel}</span>;
}
