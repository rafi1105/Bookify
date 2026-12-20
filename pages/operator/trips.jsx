import TripStatus from '../../src/components/TripStatus.jsx';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Armchair, Bus, CalendarClock, CheckCircle2, Clock, Plus, Repeat, XCircle } from 'lucide-react';
import DataTable from '../../src/components/DataTable.jsx';
import { ConfirmModal } from '../../src/components/BusActions.jsx';
import OperatorShell from '../../src/components/OperatorShell.jsx';
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Modal, ModalSection, Skeleton, Stat } from '../../src/components/ui.jsx';
import { api } from '../../src/lib/api.js';
import { COACH_LABEL, addDays, dhakaDateFromMs, dhakaToday, formatBDT, formatDateTime, formatDuration } from '../../src/lib/format.js';
import { simNowMs, useSim } from '../../src/lib/sim.js';
import { useApi } from '../../src/lib/useApi.js';
import { useToast } from '../../src/context/ToastContext.jsx';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function corridorKey(a, b, busType = '') {
  const pair = [String(a || '').trim().toLowerCase(), String(b || '').trim().toLowerCase()].sort().join('|');
  return busType ? `${pair}|${busType}` : pair;
}

function Schedule({ onDone, onClose, upcomingTrips = [], repeatingSchedules = [] }) {
  const { ready: simReady } = useSim();
  const simToday = simReady ? dhakaDateFromMs(simNowMs()) : dhakaToday();
  const routes = useApi('/api/operator/routes');
  const [f, setF] = useState({ permissionId: '', busId: '', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6], from: simToday, until: addDays(simToday, 6), never: false, fare: '' });
  const [routeQuery, setRouteQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const approved = (routes.data?.permissions || []).filter((p) => p.status === 'APPROVED');
  const perm = approved.find((p) => p.id === f.permissionId);
  // Check which buses already have a conflicting trip across the chosen schedule range.
  const durationMin = perm?.approved_duration_min;
  const window_ = durationMin && f.time && f.from
    ? `?from=${encodeURIComponent(f.from)}&until=${encodeURIComponent(f.never ? '' : f.until)}&never=${f.never ? '1' : '0'}&time=${encodeURIComponent(f.time)}&days=${encodeURIComponent(f.days.join(','))}&minutes=${durationMin}`
    : '';
  const buses = useApi(`/api/operator/buses${window_}`);
  const ready = !(routes.loading || (buses.loading && !buses.data)) && approved.length > 0;
  // Route picker: type to filter, options grouped by route so each class sits under its route.
  const routeGroups = useMemo(() => {
    const words = routeQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const groups = new Map();
    for (const p of approved) {
      const hay = `${p.origin} ${p.destination} ${COACH_LABEL[p.bus_type]}`.toLowerCase();
      if (p.id !== f.permissionId && !words.every((w) => hay.includes(w))) continue;
      const key = `${p.origin} → ${p.destination}`;
      groups.set(key, [...(groups.get(key) || []), p]);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [approved, routeQuery, f.permissionId]);
  const matching = (buses.data?.buses || []).filter((b) => b.status === 'ACTIVE' && (!perm || b.bus_type === perm.bus_type));
  const freeBuses = matching.filter((b) => !b.assigned);
  const bookedBuses = matching.filter((b) => b.assigned);

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await api('/api/operator/trips', { method: 'POST', body: { ...f, fare: Number(f.fare || perm?.approved_fare) } });
      onDone(res.trips_created);
    } catch (err) { setError(err.message); setBusy(false); }
  }
  const toggle = (d) => setF({ ...f, days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] });
  const chosenBus = matching.find((b) => b.id === f.busId);
  const flatRoutes = useMemo(() => routeGroups.flatMap(([, items]) => items), [routeGroups]);

  // 2-way synced bus count per corridor (Dhaka → Bogura and Bogura → Dhaka count as the same route).
  const corridorCounts = useMemo(() => {
    const sets = new Map();
    const add = (origin, dest, busType, busKey) => {
      if (!origin || !dest || !busKey) return;
      const k = corridorKey(origin, dest, busType || '');
      if (!sets.has(k)) sets.set(k, new Set());
      sets.get(k).add(String(busKey));
      const allK = corridorKey(origin, dest);
      if (!sets.has(allK)) sets.set(allK, new Set());
      sets.get(allK).add(String(busKey));
    };
    for (const t of upcomingTrips) {
      if (!t || t.status === 'CANCELLED' || t.status === 'COMPLETED') continue;
      add(t.origin, t.destination, t.busType || t.bus_type, t.busId || t.bus_id || t.regNo || t.bus);
    }
    for (const s of repeatingSchedules) {
      if (!s) continue;
      add(s.origin, s.destination, s.busType || s.bus_type, s.busId || s.bus_id || s.regNo || s.bus);
    }
    return sets;
  }, [upcomingTrips, repeatingSchedules]);

  return (
    <Modal title="Publish trips" subtitle="Create departures for an approved route across a date range." size="lg" onClose={onClose}
      {...(ready ? { onSubmit: save, submitLabel: 'Publish trips', submitDisabled: !f.permissionId || !f.busId || !f.days.length, busy, error } : {})}>
      {(routes.loading || (buses.loading && !buses.data)) ? <Skeleton lines={5} /> : !approved.length ? (
        <Alert kind="warn">You need an approved route first. Request one under Routes and fares and wait for the admin to approve it.</Alert>
      ) : (
        <div className="modal-sections">
          <ModalSection title="1. Choose route and class">
            <input
              type="search"
              className="input route-search"
              placeholder="Search city or class, e.g. dhaka ac or rajshahi"
              aria-label="Search routes and classes"
              value={routeQuery}
              onChange={(e) => setRouteQuery(e.target.value)}
            />
            {flatRoutes.length ? (
              <div className="pub-route-grid" role="radiogroup" aria-label="Approved routes and classes">
                {flatRoutes.map((p) => {
                  const selected = p.id === f.permissionId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`pub-route-card${selected ? ' is-selected' : ''}`}
                      onClick={() => setF({ ...f, permissionId: p.id, busId: '', fare: String(p.approved_fare) })}
                    >
                      <div className="pub-route-top">
                        <strong>{p.origin} → {p.destination}</strong>
                        <Badge tone={selected ? 'ok' : 'brand'}>{COACH_LABEL[p.bus_type] || p.bus_type}</Badge>
                      </div>
                      <div className="pub-route-meta small muted">
                        <span>{formatDuration(p.approved_duration_min)}</span>
                        <span>Max {formatBDT(p.approved_fare)}</span>
                      </div>
                      {(() => {
                        const clsCount = corridorCounts.get(corridorKey(p.origin, p.destination, p.bus_type))?.size || 0;
                        const totalCount = corridorCounts.get(corridorKey(p.origin, p.destination))?.size || 0;
                        return (
                          <div className="pub-route-count small">
                            <span className={`pub-count-pill${clsCount > 0 ? ' has-buses' : ''}`}>
                              <Bus size={11} aria-hidden="true" />
                              {clsCount > 0 ? `${clsCount} ${COACH_LABEL[p.bus_type]} active` : `No ${COACH_LABEL[p.bus_type]} scheduled`}
                            </span>
                            {totalCount > clsCount && (
                              <span className="muted">({totalCount} total 2-way)</span>
                            )}
                          </div>
                        );
                      })()}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="small muted">No approved route matches &ldquo;{routeQuery}&rdquo;. Try clearing your search.</p>
            )}
          </ModalSection>

          <ModalSection title="2. Assign bus">
            <Field label="Bus" id="s-bus" hint={perm && !matching.length ? `Add an available ${COACH_LABEL[perm.bus_type]} bus first.` : perm ? `${freeBuses.length} free · ${bookedBuses.length} booked already in this schedule.` : 'Choose a route above to filter matching buses.'}>
              <select id="s-bus" required className="select" disabled={!perm} value={f.busId} onChange={(e) => setF({ ...f, busId: e.target.value })}>
                <option value="">{perm ? 'Select a bus…' : 'Pick a route first…'}</option>
                {freeBuses.length > 0 && (
                  <optgroup label={`Available (${freeBuses.length})`}>
                    {freeBuses.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.reg_no}</option>)}
                  </optgroup>
                )}
                {bookedBuses.length > 0 && (
                  <optgroup label={`Booked already (${bookedBuses.length})`}>
                    {bookedBuses.map((b) => <option key={b.id} value={b.id}>Booked already · {b.name} · {b.reg_no} ({b.assigned.route})</option>)}
                  </optgroup>
                )}
              </select>
            </Field>
            {bookedBuses.length > 0 && (
              <ul className="assigned-list" aria-label="Buses already booked">
                {bookedBuses.map((b) => (
                  <li key={b.id} className="row small"><CalendarClock size={14} aria-hidden="true" /> <strong>{b.name}</strong> is booked already: {b.assigned.route} · {formatDateTime(b.assigned.departure_at)}{b.assigned.conflicts > 1 ? ` (${b.assigned.conflicts} overlapping dates)` : ''}</li>
                ))}
              </ul>
            )}
          </ModalSection>

          <ModalSection title="3. Schedule & fixed fare">
            <div className="pub-sched-grid">
              <Field label="Departure time (Dhaka)" id="s-time">
                <input id="s-time" type="time" required className="input" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
              </Field>
              <div className="field">
                <span className="field-label">Fare per seat (fixed)</span>
                <div className="pub-fixed-fare">
                  <strong>{perm ? formatBDT(perm.approved_fare) : '—'}</strong>
                  <span className="small muted">{perm ? 'Admin-approved route price' : 'Select a route above'}</span>
                </div>
              </div>
              <Field label="Run until" id="s-until" hint={f.never ? 'Repeats until stopped under Repeating schedules.' : `Starts today (${f.from}) automatically.`}>
                <input id="s-until" type="date" required={!f.never} disabled={f.never} min={f.from} max={addDays(f.from, 90)} className="input" value={f.never ? '' : f.until} onChange={(e) => setF({ ...f, until: e.target.value })} />
                <label className="checkbox checkbox-inline"><input type="checkbox" checked={f.never} onChange={(e) => setF({ ...f, never: e.target.checked })} /> Keep running (Never ends)</label>
              </Field>
              <div className="field">
                <span className="field-label">Parking / start terminal</span>
                <div className="pub-fixed-fare">
                  <strong>{perm ? `${perm.origin} Terminal` : '—'}</strong>
                  <span className="small muted">{perm ? `Bus parks at ${perm.origin} for this route` : 'Matches route origin'}</span>
                </div>
              </div>
            </div>
            <div className="stack-s">
              <div className="row-between">
                <span className="field-label">Runs on</span>
                <div className="row pub-day-presets">
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setF({ ...f, days: [0, 1, 2, 3, 4, 5, 6] })}>Every day</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setF({ ...f, days: [0, 1, 2, 3, 4] })}>Weekdays</button>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => setF({ ...f, days: [5, 6] })}>Weekend</button>
                </div>
              </div>
              <div className="row pub-days-row">{DAYS.map((d, i) => <button type="button" key={d} className="chip" aria-pressed={f.days.includes(i)} onClick={() => toggle(i)}>{d}</button>)}</div>
            </div>
          </ModalSection>

          {perm && (
            <div className="pub-summary small">
              <strong>{perm.origin} → {perm.destination}</strong> ({COACH_LABEL[perm.bus_type]}) · {chosenBus ? chosenBus.name : 'No bus selected'} · <strong>{f.time}</strong> · Fixed fare <strong>{formatBDT(perm.approved_fare)}</strong> · Parked at <strong>{perm.origin}</strong> · {f.never ? 'Starts today (repeating)' : `Today to ${f.until}`}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Repeating({ data, loading, error, reload, onChanged, onPublish }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const list = data?.schedules || [];
  async function stop(s) {
    setBusy(s.id);
    try {
      await api(`/api/operator/schedules?id=${s.id}`, { method: 'DELETE' });
      toast.success(`Stopped repeating schedule for ${s.origin} → ${s.destination}.`);
      reload();
      onChanged();
    } catch (err) {
      toast.error(err.message);
    }
    setBusy('');
  }
  if (loading && !data) return <Skeleton lines={4} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!list.length) {
    return (
      <EmptyState icon={Repeat} title="No repeating schedules">
        <span>Publish a schedule with &ldquo;Never (keep running)&rdquo; selected to keep departures rolling automatically.</span>
        <Button size="small" onClick={onPublish}><Plus size={15} aria-hidden="true" /> Publish trips</Button>
      </EmptyState>
    );
  }
  return (
    <section className="card card-pad stack-s repeating-panel" aria-label="Repeating schedules">
      <div className="row-between">
        <div className="row">
          <Repeat size={17} className="repeat-head-icon" aria-hidden="true" />
          <h2 className="h3">Repeating schedules</h2>
          <Badge tone="brand">{list.length} active</Badge>
        </div>
        <span className="muted small">Rolling departures keep publishing until you stop them.</span>
      </div>
      <div className="repeat-grid">
        {list.map((s) => {
          const allDays = s.days.length === 7;
          return (
            <article key={s.id} className="repeat-card">
              <div className="row-between">
                <strong className="repeat-route">{s.origin} → {s.destination}</strong>
                <Badge tone="ok">Never ends</Badge>
              </div>
              <div className="repeat-meta small muted">
                <span className="repeat-meta-item"><Clock size={13} aria-hidden="true" /> {s.time}</span>
                <span className="repeat-meta-item"><Bus size={13} aria-hidden="true" /> {s.bus}</span>
                <code className="code">{s.regNo}</code>
              </div>
              <div className="repeat-card-foot">
                <div className="repeat-days" aria-label="Running days">
                  {allDays ? (
                    <span className="repeat-day-pill is-on">Every day</span>
                  ) : (
                    DAYS.map((d, i) => (
                      <span key={d} className={`repeat-day-pill ${s.days.includes(i) ? 'is-on' : ''}`}>{d.slice(0, 2)}</span>
                    ))
                  )}
                </div>
                <Button variant="ghost" size="small" className="btn-danger-ghost" disabled={busy === s.id} onClick={() => stop(s)}>
                  {busy === s.id ? 'Stopping…' : 'Stop repeating'}
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function EditFare({ trip, url, onDone, onClose }) {
  const [fare, setFare] = useState(String(trip.fare));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await api(url, { method: 'PATCH', body: { fare: Number(fare) } }); onDone(); } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="Change fare" subtitle={`${trip.origin} → ${trip.destination} · ${formatDateTime(trip.departureAt)}`} size="sm" onClose={onClose} onSubmit={save} submitLabel="Save fare" busy={busy} submitDisabled={!fare} error={error}>
      <Field label="Fare per seat (BDT)" id="f-fare" hint="Cannot exceed the approved fare for the route. Booked passengers keep what they paid."><input id="f-fare" type="number" min="50" className="input" value={fare} onChange={(e) => setFare(e.target.value)} /></Field>
    </Modal>
  );
}

function Manifest({ trip, onClose }) {
  const { loading, error, data } = useApi(`/api/operator/trips/${trip.id}/manifest`);
  return (
    <Modal title={`Manifest · ${trip.origin} → ${trip.destination}`} subtitle={`${formatDateTime(trip.departureAt)} · ${trip.bus} · ${trip.regNo}`} size="xl" onClose={onClose}
      footer={<><Button type="button" variant="secondary" onClick={onClose}>Close</Button><Button type="button" onClick={() => window.print()}>Print</Button></>}>
      {loading ? <Skeleton lines={4} /> : error ? <ErrorState error={error} /> : !data.passengers.length ? <p className="muted">No confirmed passengers yet.</p> : (
        <div className="table-wrap"><table className="table"><thead><tr><th>Seat</th><th>Passenger</th><th>Phone</th><th>Boards at</th><th>PNR</th></tr></thead>
          <tbody>{data.passengers.map((p) => <tr key={p.seat}><td><strong>{p.seat}</strong></td><td>{p.passenger}<div className="muted small">{p.age} · {p.gender}</div></td><td>{p.contact_phone}</td><td>{p.boarding}</td><td><Link href={`/operator/bookings?q=${p.pnr}`}><code className="code">{p.pnr}</code></Link></td></tr>)}</tbody></table></div>
      )}
    </Modal>
  );
}

function CancelTrip({ trip, onDone, onClose }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await api(`/api/operator/trips/${trip.id}/cancel`, { method: 'POST', body: { reason } }); onDone(); } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="Cancel this trip" size="sm" onClose={onClose} onSubmit={go} submitLabel="Cancel trip" cancelLabel="Keep trip" submitTone="danger" busy={busy} submitDisabled={reason.trim().length < 5} error={error}>
      <div className="stack">
        <Alert kind="warn">All {trip.sold} confirmed passenger{trip.sold === 1 ? '' : 's'} will receive a full refund. This cannot be undone.</Alert>
        <Field label="Reason shown to passengers" id="c-reason"><textarea id="c-reason" className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export default function OperatorTrips() {
  const toast = useToast();
  const [scope, setScope] = useState('upcoming');
  const { loading, error, data, reload } = useApi(`/api/operator/trips?scope=${scope === 'past' ? 'past' : 'upcoming'}`);
  const schedules = useApi('/api/operator/schedules');
  const [modal, setModal] = useState(null);
  const repeatingCount = schedules.data?.schedules?.length || 0;
  const summary = useMemo(() => {
    const list = data?.trips || [];
    const total = list.length;
    const active = list.filter((t) => ['SCHEDULED', 'BOARDING', 'EN_ROUTE'].includes(t.status)).length;
    const completed = list.filter((t) => t.status === 'COMPLETED').length;
    const disrupted = list.filter((t) => ['DELAYED', 'CANCELLED'].includes(t.status)).length;
    const sold = list.reduce((n, t) => n + (t.status === 'CANCELLED' ? 0 : Number(t.sold || 0)), 0);
    const capacity = list.reduce((n, t) => n + (t.status === 'CANCELLED' ? 0 : Number(t.capacity || 0)), 0);
    return { total, active, completed, disrupted, sold, capacity };
  }, [data]);
  const columns = (sc) => [
    { key: 'dep', label: 'Departure', sort: (t) => t.departureAt, className: 'nowrap', render: (t) => <span className="trip-dep">{formatDateTime(t.departureAt)}</span> },
    { key: 'route', label: 'Route', sort: (t) => `${t.origin} ${t.destination}`, render: (t) => <strong>{t.origin} → {t.destination}</strong> },
    { key: 'bus', label: 'Bus', sort: (t) => t.regNo, render: (t) => <div className="trip-bus-cell"><strong>{t.bus}</strong><span className="muted small">{t.regNo}</span></div> },
    { key: 'sold', label: 'Sold', sort: (t) => t.sold, className: 'nowrap', render: (t) => (
      <div className="sold-cell">
        <span className="small"><strong>{t.sold}</strong>/{t.capacity}</span>
        <progress className="sold-bar" max={Math.max(1, t.capacity)} value={t.sold} aria-label={`${t.sold} of ${t.capacity} seats sold`} />
      </div>
    ) },
    { key: 'fare', label: 'Fare', sort: (t) => t.fare, className: 'nowrap', render: (t) => <strong>{formatBDT(t.fare)}</strong> },
    { key: 'status', label: 'Status', sort: (t) => t.status, render: (t) => <TripStatus trip={t} /> },
    { key: 'actions', label: '', align: 'right', className: 'nowrap', render: (t) => (
      <div className="row-actions">
        <Button variant="ghost" size="small" onClick={() => setModal({ kind: 'manifest', trip: t })}>Manifest</Button>
        {sc === 'upcoming' && ['SCHEDULED', 'DELAYED'].includes(t.status) && <Button variant="ghost" size="small" onClick={() => setModal({ kind: 'fare', trip: t })}>Fare</Button>}
        {sc === 'upcoming' && ['SCHEDULED', 'DELAYED'].includes(t.status) && <Button variant="ghost" size="small" className="btn-danger-ghost" onClick={() => setModal({ kind: 'cancel', trip: t })}>Cancel</Button>}
        {t.sold === 0 && <Button variant="ghost" size="small" className="btn-danger-ghost" onClick={() => setModal({ kind: 'delete', trip: t })}>Delete</Button>}
      </div>
    ) },
  ];
  const filters = [{ key: 'status', label: 'Status', options: [['SCHEDULED', 'Scheduled'], ['DELAYED', 'Delayed'], ['EN_ROUTE', 'En route'], ['COMPLETED', 'Completed'], ['CANCELLED', 'Cancelled']], match: (t, v) => t.status === v }];
  return (
    <OperatorShell title="Trips" subtitle="Published departures, passenger manifests and cancellations." actions={<Button onClick={() => setModal({ kind: 'schedule' })}><Plus size={16} aria-hidden="true" /> Publish trips</Button>}>
      <div className="tabs" role="tablist">
        <button role="tab" className="tab" aria-selected={scope === 'upcoming'} onClick={() => setScope('upcoming')}>Upcoming</button>
        <button role="tab" className="tab" aria-selected={scope === 'past'} onClick={() => setScope('past')}>Past</button>
        <button role="tab" className="tab" aria-selected={scope === 'repeating'} onClick={() => setScope('repeating')}>
          Repeating schedules{repeatingCount ? ` (${repeatingCount})` : ''}
        </button>
      </div>
      {scope === 'repeating' ? (
        <Repeating
          data={schedules.data}
          loading={schedules.loading}
          error={schedules.error}
          reload={schedules.reload}
          onChanged={reload}
          onPublish={() => setModal({ kind: 'schedule' })}
        />
      ) : (
        <>
          {!loading && !error && data?.trips?.length > 0 && (
            <div className="kpi-row">
              <Stat icon={CalendarClock} tone="info" label={scope === 'upcoming' ? 'Upcoming trips' : 'Past trips'} value={summary.total} />
              <Stat icon={CheckCircle2} tone="ok" label={scope === 'upcoming' ? 'Active / scheduled' : 'Completed'} value={scope === 'upcoming' ? summary.active : summary.completed} />
              <Stat icon={Armchair} tone="brand" label="Seats sold" value={summary.sold} hint={summary.capacity ? `of ${summary.capacity} capacity` : undefined} />
              <Stat icon={XCircle} tone={summary.disrupted ? 'danger' : 'warn'} label="Delayed / cancelled" value={summary.disrupted} />
            </div>
          )}
          {loading ? <Skeleton lines={6} /> : error ? <ErrorState error={error} onRetry={reload} /> : (
            <DataTable rows={data.trips} columns={columns(scope)} filters={filters} dateField={(t) => t.departureAt} initialSort={{ key: 'dep', dir: scope === 'past' ? 'desc' : 'asc' }} key={scope}
              searchPlaceholder="Search route, bus or registration" searchText={(t) => `${t.origin} ${t.destination} ${t.bus} ${t.regNo}`}
              empty={<EmptyState icon={CalendarClock} title={`No ${scope} trips`}>{scope === 'upcoming' ? 'Publish trips to put your buses on sale.' : 'Completed trips appear here.'}</EmptyState>} />
          )}
        </>
      )}
      {modal?.kind === 'schedule' && <Schedule upcomingTrips={data?.trips || []} repeatingSchedules={schedules.data?.schedules || []} onClose={() => setModal(null)} onDone={(n) => { setModal(null); toast.success(`${n} trip${n === 1 ? '' : 's'} published.`); schedules.reload(); reload(); }} />}
      {modal?.kind === 'fare' && <EditFare trip={modal.trip} url={`/api/operator/trips/${modal.trip.id}`} onClose={() => setModal(null)} onDone={() => { setModal(null); toast.success('Fare updated.'); reload(); }} />}
      {modal?.kind === 'delete' && <ConfirmModal title="Delete this trip?" message={`${modal.trip.origin} → ${modal.trip.destination}, ${formatDateTime(modal.trip.departureAt)} has no bookings and will be removed. This cannot be undone.`}
        onClose={() => setModal(null)} onConfirm={async () => { await api(`/api/operator/trips/${modal.trip.id}`, { method: 'DELETE' }); setModal(null); toast.success('Trip deleted.'); reload(); }} />}
      {modal?.kind === 'manifest' && <Manifest trip={modal.trip} onClose={() => setModal(null)} />}
      {modal?.kind === 'cancel' && <CancelTrip trip={modal.trip} onClose={() => setModal(null)} onDone={() => { setModal(null); toast.success('Trip cancelled. Passenger refunds have been queued.'); reload(); }} />}
    </OperatorShell>
  );
}
