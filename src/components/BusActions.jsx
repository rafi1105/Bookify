import { useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, Check, Clock, Search, Sparkles, Tag } from 'lucide-react';
import { Alert, Badge, Field, Modal, ModalSection, Skeleton } from './ui.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { AMENITY_OPTIONS, DEFAULT_DAILY_RATE } from '../lib/charter.js';
import { COACH_LABEL, addDays, dhakaDateFromMs, dhakaToday, formatBDT, formatDuration } from '../lib/format.js';
import { simNowMs, useSim } from '../lib/sim.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME_PRESETS = ['06:00', '08:00', '14:00', '22:00', '23:30'];
const OFFER_PRESETS = [0, 5, 10, 15, 20];
const TURNAROUND_PRESETS = [
  { label: '30 min', min: 30 },
  { label: '45 min', min: 45 },
  { label: '1 hour', min: 60 },
  { label: '1h 30m', min: 90 },
  { label: '2 hours', min: 120 },
];
const RANGE_PRESETS = [
  { label: '1 day', days: 0 },
  { label: '7 days', days: 6 },
  { label: '14 days', days: 13 },
  { label: '30 days', days: 29 },
];
const CONDITIONS = [['NORMAL', 'Normal'], ['IN_TRAFFIC', 'In traffic'], ['ACCIDENT', 'Accident'], ['BREAKDOWN', 'Breakdown']];

function formatClock12(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function arrivalClock12(hhmm, durationMin) {
  if (!hhmm || !durationMin) return '';
  const [hStr, mStr] = hhmm.split(':');
  const total = Number(hStr) * 60 + Number(mStr) + Number(durationMin);
  const nextDay = Math.floor(total / 1440);
  const rem = total % 1440;
  const h = Math.floor(rem / 60);
  const m = rem % 60;
  return `${formatClock12(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)}${nextDay > 0 ? ` (+${nextDay}d)` : ''}`;
}

function countScheduledTrips(from, until, days, never) {
  if (!from || !days.length) return 0;
  if (never) return null;
  if (!until || until < from) return 0;
  const set = new Set(days);
  let count = 0;
  let cur = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${until}T12:00:00Z`);
  for (let i = 0; i < 95 && cur <= end; i += 1) {
    if (set.has(cur.getUTCDay())) count += 1;
    cur = new Date(cur.getTime() + 86400000);
  }
  return count;
}

// Generic confirmation dialog for destructive actions. The server refuses unsafe deletes with a clear message.
export function ConfirmModal({ title, message, confirm = 'Delete', onConfirm, onClose, children }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await onConfirm(); } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title={title} size="sm" onClose={onClose} onSubmit={go} submitLabel={confirm} submitTone="danger" busy={busy} error={error}>
      <p>{message}</p>
      {children}
    </Modal>
  );
}

// Edit the details of a bus. Model, amenities and charter settings appear when the caller has them.
export function EditBusModal({ bus, patchUrl, onDone, onClose }) {
  const hasExtras = bus.model_no !== undefined;
  const [f, setF] = useState({
    name: bus.name || '',
    regNo: bus.reg_no || '',
    modelNo: bus.model_no || '',
    imageUrl: bus.image_url || '',
    amenities: bus.amenities || [],
    charterEnabled: Boolean(bus.charterEnabled ?? bus.charter_enabled),
    charterRatePerDay: bus.charterRatePerDay ?? bus.charter_rate_per_day ?? '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { const v = e.target.value; setF((p) => ({ ...p, [k]: v })); };
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    const body = { name: f.name, regNo: f.regNo, imageUrl: f.imageUrl };
    if (hasExtras) {
      body.modelNo = f.modelNo;
      body.amenities = f.amenities;
      body.charterEnabled = f.charterEnabled;
      body.charterRatePerDay = f.charterEnabled && f.charterRatePerDay !== '' ? Number(f.charterRatePerDay) : null;
    }
    try { await api(patchUrl(bus.id), { method: 'PATCH', body }); onDone(); } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="Edit bus" subtitle={`Bus code ${bus.code}. Class and seat layout cannot change: delete and re-add the bus for that.`} size="md" onClose={onClose} onSubmit={save} submitLabel="Save changes" busy={busy} error={error}>
      <div className="stack">
        <div className="form-grid">
          <Field label="Coach name" id="e-name"><input id="e-name" required className="input" value={f.name} onChange={set('name')} autoComplete="off" /></Field>
          <Field label="Registration number" id="e-reg"><input id="e-reg" required className="input" value={f.regNo} onChange={set('regNo')} autoComplete="off" /></Field>
          {hasExtras && <Field label="Model" id="e-model"><input id="e-model" required className="input" value={f.modelNo} onChange={set('modelNo')} autoComplete="off" /></Field>}
          <Field label="Image URL" id="e-img" hint="Leave empty for no photo."><input id="e-img" type="url" className="input" placeholder="https://" value={f.imageUrl} onChange={set('imageUrl')} autoComplete="off" /></Field>
        </div>
        {hasExtras && (
          <div className="stack-s"><span className="field-label">Amenities</span>
            <div className="row">{AMENITY_OPTIONS.map((a) => (
              <button type="button" key={a} className="chip" aria-pressed={f.amenities.includes(a)} onClick={() => setF((p) => ({ ...p, amenities: p.amenities.includes(a) ? p.amenities.filter((x) => x !== a) : [...p.amenities, a] }))}>{a}</button>
            ))}</div>
          </div>
        )}
        {hasExtras && (
          <div className="stack-s">
            <span className="field-label">Custom vacation &amp; charter trips</span>
            <label className="checkbox">
              <input type="checkbox" checked={f.charterEnabled} onChange={(e) => setF((p) => ({ ...p, charterEnabled: e.target.checked }))} />
              Available for passenger custom vacation / charter requests
            </label>
            {f.charterEnabled && (
              <Field label="Daily charter rate (BDT)" id="e-charter-rate" hint={`Optional. Defaults to ${formatBDT(DEFAULT_DAILY_RATE[bus.busType || bus.bus_type] || 18000)} / day if left blank.`}>
                <input id="e-charter-rate" type="number" min="1000" max="500000" step="500" className="input" placeholder={String(DEFAULT_DAILY_RATE[bus.busType || bus.bus_type] || 18000)} value={f.charterRatePerDay} onChange={set('charterRatePerDay')} />
              </Field>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

// Quick-assign a specific bus to an approved route schedule directly from its Bus Details page.
export function AssignBusModal({ bus, onDone, onClose }) {
  const { ready: simReady } = useSim();
  const simToday = simReady ? dhakaDateFromMs(simNowMs()) : dhakaToday();
  const routes = useApi('/api/operator/routes');
  const [f, setF] = useState({
    permissionId: '',
    time: '08:00',
    days: [0, 1, 2, 3, 4, 5, 6],
    from: simToday,
    until: addDays(simToday, 6),
    never: false,
    fare: '',
    roundTrip: true,
    turnaroundMin: 60,
  });
  const [routeQuery, setRouteQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const approved = useMemo(
    () => (routes.data?.permissions || []).filter((p) => p.status === 'APPROVED' && p.bus_type === bus.busType),
    [routes.data, bus.busType],
  );
  const perm = approved.find((p) => p.id === f.permissionId);
  const reversePerm = useMemo(() => {
    if (!perm) return null;
    return approved.find((p) =>
      p.id !== perm.id &&
      p.origin.trim().toLowerCase() === perm.destination.trim().toLowerCase() &&
      p.destination.trim().toLowerCase() === perm.origin.trim().toLowerCase()) || null;
  }, [approved, perm]);
  const enableReturn = Boolean(reversePerm && f.roundTrip);
  const returnTiming = useMemo(() => {
    if (!perm || !reversePerm) return null;
    const [h, m] = (f.time || '08:00').split(':').map(Number);
    const total = h * 60 + m + Number(perm.approved_duration_min || 0) + Number(f.turnaroundMin || 60);
    const nextDay = Math.floor(total / 1440);
    const rem = total % 1440;
    const retHHMM = `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
    const retArr = arrivalClock12(retHHMM, reversePerm.approved_duration_min);
    return { dep: formatClock12(retHHMM), arr: retArr, nextDay };
  }, [perm, reversePerm, f.time, f.turnaroundMin]);

  const filteredRoutes = useMemo(() => {
    const words = routeQuery.toLowerCase().split(/\s+/).filter(Boolean);
    return approved
      .filter((p) => {
        if (!words.length) return true;
        const hay = `${p.origin} ${p.destination} ${COACH_LABEL[p.bus_type]}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => `${a.origin} ${a.destination}`.localeCompare(`${b.origin} ${b.destination}`));
  }, [approved, routeQuery]);

  const ready = !routes.loading && approved.length > 0;
  const toggleDay = (d) => setF((p) => ({ ...p, days: p.days.includes(d) ? p.days.filter((x) => x !== d) : [...p.days, d].sort((a, b) => a - b) }));

  const approvedFare = perm ? Number(perm.approved_fare) : 0;
  const enteredFare = Number(f.fare || 0);
  const discountPct = approvedFare > 0 && enteredFare >= 50 && enteredFare < approvedFare
    ? Math.round(((approvedFare - enteredFare) / approvedFare) * 100)
    : 0;
  const discountSave = discountPct > 0 ? Math.round(approvedFare - enteredFare) : 0;
  const tripCount = countScheduledTrips(f.from, f.until, f.days, f.never);
  const estArrival = perm ? arrivalClock12(f.time, perm.approved_duration_min) : '';

  function selectRoute(p) {
    setF((prev) => ({ ...prev, permissionId: p.id, fare: String(p.approved_fare) }));
  }

  function applyDiscount(pct) {
    if (!approvedFare) return;
    const next = Math.max(50, Math.round((approvedFare * (100 - pct)) / 100));
    setF((prev) => ({ ...prev, fare: String(next) }));
  }

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await api('/api/operator/trips', {
        method: 'POST',
        body: {
          ...f,
          busId: bus.id,
          fare: Number(f.fare || perm?.approved_fare),
          returnPermissionId: enableReturn ? reversePerm.id : undefined,
          turnaroundMin: enableReturn ? Number(f.turnaroundMin) : undefined,
        },
      });
      onDone(res.trips_created);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const totalToPublish = tripCount ? (enableReturn ? tripCount * 2 : tripCount) : 0;
  const submitLabel = !perm
    ? 'Select a route'
    : f.never
      ? (enableReturn ? 'Start 2-way repeating schedule' : 'Start repeating schedule')
      : totalToPublish > 0
        ? `Publish ${totalToPublish} trip${totalToPublish === 1 ? '' : 's'}${enableReturn ? ' (2-way)' : ''}`
        : 'Assign and publish';

  const subtitle = [bus.code, bus.regNo, COACH_LABEL[bus.busType], bus.capacity ? `${bus.capacity} seats` : null].filter(Boolean).join(' · ');

  return (
    <Modal title={`Assign ${bus.name} to a trip`} subtitle={subtitle} size="lg" onClose={onClose}
      {...(ready ? { onSubmit: save, submitLabel, submitDisabled: !perm || !f.days.length || (!f.never && tripCount === 0), busy, error } : {})}>
      {routes.loading ? <Skeleton lines={5} /> : !approved.length ? (
        <Alert kind="warn">You have no approved {COACH_LABEL[bus.busType]} routes yet. Request one under Routes and fares first.</Alert>
      ) : (
        <div className="modal-sections">
          <ModalSection title="1. Choose approved route">
            <div className="route-picker-head">
              <div className="search-box route-picker-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" className="table-search-input" placeholder="Filter by city, e.g. Dhaka, Rajshahi…" aria-label="Filter approved routes" value={routeQuery} onChange={(e) => setRouteQuery(e.target.value)} />
              </div>
              <span className="muted small">
                {routeQuery.trim() ? `Showing ${filteredRoutes.length} of ${approved.length}` : `${approved.length} approved ${COACH_LABEL[bus.busType]} route${approved.length === 1 ? '' : 's'}`}
              </span>
            </div>

            {!filteredRoutes.length ? (
              <div className="route-picker-empty">
                <span className="muted small">No routes match &ldquo;{routeQuery}&rdquo;.</span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setRouteQuery('')}>Clear search</button>
              </div>
            ) : (
              <div className="route-card-grid" role="radiogroup" aria-label="Approved routes">
                {filteredRoutes.map((p) => {
                  const active = p.id === f.permissionId;
                  return (
                    <button key={p.id} type="button" role="radio" aria-checked={active} className={`route-pick-card ${active ? 'is-selected' : ''}`} onClick={() => selectRoute(p)}>
                      <div className="row-between">
                        <strong className="route-pick-title">{p.origin} <ArrowRight size={14} aria-hidden="true" /> {p.destination}</strong>
                        <span className="route-pick-check" aria-hidden="true">{active && <Check size={14} />}</span>
                      </div>
                      <div className="row-between small muted">
                        <span><Clock size={12} aria-hidden="true" /> {formatDuration(p.approved_duration_min)}</span>
                        <span>Max {formatBDT(p.approved_fare)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </ModalSection>

          <ModalSection title="2. Departure time &amp; fare">
            <div className="assign-grid">
              <div className="stack-s">
                <Field label="Departure time (Dhaka)" id="a-time" hint={estArrival ? `Estimated arrival: ${estArrival}` : 'Choose a route above to see arrival time.'}>
                  <input id="a-time" type="time" required className="input" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
                </Field>
                <div className="preset-row" aria-label="Quick departure times">
                  {TIME_PRESETS.map((t) => (
                    <button key={t} type="button" className="chip chip-sm" aria-pressed={f.time === t} onClick={() => setF((p) => ({ ...p, time: t }))}>{formatClock12(t)}</button>
                  ))}
                </div>
              </div>

              <div className="stack-s">
                <Field label="Fare per seat (BDT)" id="a-fare" hint={perm ? `Approved ceiling: ${formatBDT(approvedFare)}.` : 'Select a route to auto-fill fare.'}>
                  <input id="a-fare" type="number" required min="50" max={approvedFare || 20000} className="input" placeholder={approvedFare ? String(approvedFare) : 'Select route first'} value={f.fare} onChange={(e) => setF({ ...f, fare: e.target.value })} />
                </Field>
                {perm && (
                  <div className="preset-row" aria-label="Quick offer discounts">
                    {OFFER_PRESETS.map((pct) => {
                      const target = Math.max(50, Math.round((approvedFare * (100 - pct)) / 100));
                      return (
                        <button key={pct} type="button" className="chip chip-sm" aria-pressed={enteredFare === target} onClick={() => applyDiscount(pct)}>
                          {pct === 0 ? 'Regular' : `${pct}% off`}
                        </button>
                      );
                    })}
                  </div>
                )}
                {discountPct > 0 && (
                  <div className="offer-preview small">
                    <Tag size={14} aria-hidden="true" />
                    <span><strong>{discountPct}% off offer</strong> (save {formatBDT(discountSave)}/seat) — prioritized in passenger search.</span>
                  </div>
                )}
              </div>
            </div>
          </ModalSection>

          <ModalSection title="3. Schedule dates &amp; days">
            <div className="repeat-toggle" role="tablist" aria-label="Schedule mode">
              <button type="button" role="tab" className="repeat-tab" aria-selected={!f.never} onClick={() => setF((p) => ({ ...p, never: false, until: p.until && p.until >= p.from ? p.until : addDays(p.from, 6) }))}>Fixed date range</button>
              <button type="button" role="tab" className="repeat-tab" aria-selected={f.never} onClick={() => setF((p) => ({ ...p, never: true }))}>Keep running (Never ends)</button>
            </div>

            <div className="assign-grid">
              <Field label="First date" id="a-from">
                <input id="a-from" type="date" required min={dhakaToday()} className="input" value={f.from} onChange={(e) => setF((p) => ({ ...p, from: e.target.value, until: p.until < e.target.value ? e.target.value : p.until }))} />
              </Field>
              {f.never ? (
                <div className="repeat-info">
                  <Sparkles size={16} aria-hidden="true" />
                  <div className="stack-xs">
                    <strong>Rolling 60-day schedule</strong>
                    <span className="muted small">New trips publish automatically until you pause it under Trips.</span>
                  </div>
                </div>
              ) : (
                <div className="stack-s">
                  <Field label="Last date" id="a-until">
                    <input id="a-until" type="date" required min={f.from} max={addDays(f.from, 90)} className="input" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} />
                  </Field>
                  <div className="preset-row" aria-label="Quick date range">
                    {RANGE_PRESETS.map((r) => {
                      const target = addDays(f.from, r.days);
                      return (
                        <button key={r.label} type="button" className="chip chip-sm" aria-pressed={f.until === target} onClick={() => setF((p) => ({ ...p, until: target }))}>{r.label}</button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="stack-s">
              <div className="row-between">
                <span className="field-label">Runs on</span>
                <div className="preset-row">
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setF((p) => ({ ...p, days: [0, 1, 2, 3, 4, 5, 6] }))}>Every day</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setF((p) => ({ ...p, days: [0, 1, 2, 3, 4] }))}>Sun–Thu</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setF((p) => ({ ...p, days: [5, 6] }))}>Fri–Sat</button>
                </div>
              </div>
              <div className="row">{DAYS.map((d, i) => <button type="button" key={d} className="chip" aria-pressed={f.days.includes(i)} onClick={() => toggleDay(i)}>{d}</button>)}</div>
            </div>
          </ModalSection>

            {reversePerm && (
              <div className="roundtrip-box">
                <label className="checkbox">
                  <input type="checkbox" checked={f.roundTrip} onChange={(e) => setF((p) => ({ ...p, roundTrip: e.target.checked }))} />
                  <strong>Also schedule return trip ({reversePerm.origin} → {reversePerm.destination})</strong>
                </label>
                {f.roundTrip && returnTiming && (
                  <div className="roundtrip-details">
                    <div className="preset-row" aria-label="Turnaround break">
                      <span className="small muted">Break before return:</span>
                      {TURNAROUND_PRESETS.map((t) => (
                        <button key={t.min} type="button" className="chip chip-sm" aria-pressed={Number(f.turnaroundMin) === t.min} onClick={() => setF((p) => ({ ...p, turnaroundMin: t.min }))}>{t.label}</button>
                      ))}
                    </div>
                    <p className="small muted">
                      Return departure auto-scheduled for <strong>{returnTiming.dep}{returnTiming.nextDay ? ` (+${returnTiming.nextDay}d)` : ''} → {returnTiming.arr}</strong> on the same bus.
                    </p>
                  </div>
                )}
              </div>
            )}

            {perm && (
            <div className="assign-summary">
              <div className="row">
                <CalendarClock size={18} aria-hidden="true" />
                <div className="stack-xs">
                  <strong>
                    {perm.origin} → {perm.destination} · {formatClock12(f.time)} → {estArrival}
                    {enableReturn && returnTiming ? ` · Return ${returnTiming.dep}${returnTiming.nextDay ? ` (+${returnTiming.nextDay}d)` : ''}` : ''}
                  </strong>
                  <span className="small muted">
                    {f.never ? `Repeats on ${f.days.length === 7 ? 'every day' : f.days.map((d) => DAYS[d]).join(', ')} starting ${f.from}` : `${totalToPublish} departure${totalToPublish === 1 ? '' : 's'} from ${f.from} to ${f.until}${enableReturn ? ' (outbound + return)' : ''}`}
                  </span>
                </div>
              </div>
              <div className="row">
                {discountPct > 0 && <Badge tone="warn">{discountPct}% off</Badge>}
                <Badge tone="brand">{formatBDT(enteredFare || approvedFare)} / seat</Badge>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

// Update availability (Active / Off duty) and live road condition directly from Bus Details.
export function UpdateBusStatusModal({ bus, live, patchUrl, admin = false, onDone, onClose }) {
  const [delay, setDelay] = useState('60');
  const [f, setF] = useState({
    status: bus.status === 'OFF_DUTY' ? 'OFF_DUTY' : bus.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
    condition: bus.condition || 'NORMAL',
    note: bus.conditionNote || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api(patchUrl(bus.id), {
        method: 'PATCH',
        body: {
          status: f.status !== bus.status ? f.status : undefined,
          condition: f.condition !== bus.condition || (f.condition === 'IN_TRAFFIC' && live?.currentTrip) ? f.condition : undefined,
          note: f.note,
          delayMin: f.condition === 'IN_TRAFFIC' && live?.currentTrip ? Number(delay) : undefined,
        },
      });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Update bus status" subtitle={`${bus.name} · ${bus.code}`} size="sm" onClose={onClose} onSubmit={save} submitLabel="Save status" busy={busy} error={error}>
      <div className="stack">
        <Field label="Availability" id="bs-status" hint="Off duty buses cannot be assigned new trips.">
          <select id="bs-status" className="select" value={f.status} disabled={bus.status === 'SUSPENDED' && !admin} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="ACTIVE">Available for trips</option>
            <option value="OFF_DUTY">Off duty</option>
            {admin && <option value="SUSPENDED">Suspended</option>}
          </select>
        </Field>
        <Field label="Live condition" id="bs-cond">
          <select id="bs-cond" className="select" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>
            {CONDITIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {f.condition === 'IN_TRAFFIC' && live?.currentTrip && (
          <Field label="Expected delay" id="bs-delay">
            <select id="bs-delay" className="select" value={delay} onChange={(e) => setDelay(e.target.value)}>
              {[['30', '30 minutes'], ['60', '1 hour'], ['90', '1 hour 30 minutes'], ['120', '2 hours'], ['180', '3 hours'], ['240', '4 hours']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        )}
        <Field label="Note" id="bs-note" hint="Shown in Fleet playground and Bus details.">
          <input id="bs-note" className="input" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
