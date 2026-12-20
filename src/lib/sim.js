import { useEffect, useState } from 'react';

// Simulation clock shared by every screen.
// speed = 0 means paused, 1 = real time, 60 = 1 real second is 1 simulated minute.
// Only fleet movement & scheduling previews use it; seat holds and payments stay on real time.
let state = null;
let pending = null;
let lastRunningSpeed = 60;
const listeners = new Set();

function notify() {
  for (const fn of listeners) fn(state);
}

function applyServer(d) {
  const spd = Number(d.speed);
  if (spd > 0) lastRunningSpeed = spd;
  state = {
    speed: spd,
    paused: spd === 0,
    lastRunningSpeed,
    realAnchor: d.realAnchorMs,
    simAnchor: d.simAnchorMs,
    skew: d.serverNowMs - Date.now(),
  };
  notify();
  return state;
}

function load() {
  pending ||= fetch('/api/sim', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('sim'))))
    .then(applyServer)
    .catch(() => {
      state = { speed: 1, paused: false, lastRunningSpeed: 60, realAnchor: 0, simAnchor: 0, skew: 0 };
      notify();
      return state;
    });
  return pending;
}

export function reloadSim() {
  pending = null;
  return load();
}

// Simulated "now" in ms. Freezes cleanly when paused (speed === 0).
export function simNowMs() {
  if (!state) return Date.now();
  if (state.speed === 0 || state.paused) return state.simAnchor;
  if (state.speed === 1) return Date.now() + (state.skew || 0);
  return state.simAnchor + (Date.now() + state.skew - state.realAnchor) * state.speed;
}

// Update simulation speed or pause/reset from ANY screen (admin, vendor, passenger).
export async function updateSim({ speed, reset = false } = {}) {
  try {
    const r = await fetch('/api/sim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ speed, reset }),
    });
    if (r.ok) {
      const d = await r.json();
      if (d && typeof d.speed === 'number') {
        if (d.speed === 0) {
          return applyServer(d);
        }
        return applyServer(d);
      }
    }
  } catch {
    // Fall back to local client freeze/speed below if offline.
  }
  const nowSim = reset ? Date.now() : simNowMs();
  const nextSpeed = speed !== undefined ? Number(speed) : (state?.speed ?? 1);
  if (nextSpeed > 0) lastRunningSpeed = nextSpeed;
  state = {
    speed: nextSpeed,
    paused: nextSpeed === 0,
    lastRunningSpeed,
    realAnchor: Date.now(),
    simAnchor: nowSim,
    skew: state?.skew || 0,
  };
  notify();
  return state;
}

export function toggleSimPause() {
  if (!state) return updateSim({ speed: 0 });
  if (state.speed === 0 || state.paused) {
    return updateSim({ speed: state.lastRunningSpeed || 60 });
  }
  return updateSim({ speed: 0 });
}

export function useSim() {
  const [s, setS] = useState(state);
  useEffect(() => {
    let live = true;
    const onChange = (next) => { if (live) setS(next ? { ...next } : null); };
    listeners.add(onChange);
    load().then((v) => { if (live) setS({ ...v }); });
    return () => {
      live = false;
      listeners.delete(onChange);
    };
  }, []);
  return {
    ready: Boolean(s),
    speed: s?.speed ?? 1,
    paused: Boolean(s?.paused || s?.speed === 0),
    lastRunningSpeed: s?.lastRunningSpeed || 60,
  };
}
