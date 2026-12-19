import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Bus, CalendarPlus, CheckCircle2, MapPin, Navigation, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Field, Modal, Skeleton, Stat } from './ui.jsx';
import { AssignBusModal, ConfirmModal, EditBusModal } from './BusActions.jsx';
import RouteTrack from './RouteTrack.jsx';
import { Until } from './Clock.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useLive } from '../lib/useLive.js';
import { reloadSim, useSim } from '../lib/sim.js';
import { COACH_LABEL, formatDateTime, formatDuration, formatTime } from '../lib/format.js';

export const STATE_META = {
  AVAILABLE: { label: 'Available', tone: 'ok' },
  ON_TRIP: { label: 'On trip', tone: 'info' },
  IN_TRAFFIC: { label: 'In traffic', tone: 'warn' },
  ACCIDENT: { label: 'Accident', tone: 'danger' },
  BREAKDOWN: { label: 'Breakdown', tone: 'danger' },
  OFF_DUTY: { label: 'Off duty', tone: '' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
};
const CONDITIONS = [['NORMAL', 'Normal'], ['IN_TRAFFIC', 'In traffic'], ['ACCIDENT', 'Accident'], ['BREAKDOWN', 'Breakdown']];

function UpdateModal({ bus, patchUrl, admin, onDone, onClose }) {
  const [delay, setDelay] = useState('60');
  const [f, setF] = useState({ status: bus.status === 'OFF_DUTY' ? 'OFF_DUTY' : bus.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE', condition: bus.condition, note: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api(patchUrl(bus.id), { method: 'PATCH', body: { status: f.status !== bus.status ? f.status : undefined, condition: f.condition !== bus.condition || (f.condition === 'IN_TRAFFIC' && bus.current_trip) ? f.condition : undefined, note: f.note, delayMin: f.condition === 'IN_TRAFFIC' && bus.current_trip ? Number(delay) : undefined } });
      onDone();
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title={bus.name} subtitle={`Bus code ${bus.code}`} size="sm" onClose={onClose} onSubmit={save} submitLabel="Save update" busy={busy} error={error}>
      <div className="stack">
        <Field label="Availability" id="u-status" hint="Off duty buses cannot be given new trips. A bus with running or upcoming trips cannot go off duty.">
          <select id="u-status" className="select" value={f.status} disabled={bus.status === 'SUSPENDED' && !admin} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="ACTIVE">Available for trips</option><option value="OFF_DUTY">Off duty</option>{admin && <option value="SUSPENDED">Suspended</option>}
          </select>
        </Field>
        <Field label="Live condition" id="u-cond"><select id="u-cond" className="select" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>
          {CONDITIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.condition === 'IN_TRAFFIC' && bus.current_trip && (
          <Field label="Expected delay" id="u-delay" hint="The bus stops for this long. Its arrival, and the departure of its next trip, move later by the same amount.">
            <select id="u-delay" className="select" value={delay} onChange={(e) => setDelay(e.target.value)}>
              {[['30', '30 minutes'], ['60', '1 hour'], ['90', '1 hour 30 minutes'], ['120', '2 hours'], ['180', '3 hours'], ['240', '4 hours']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        )}
        <Field label="Note" id="u-note" hint="Shown on the playground, e.g. location or cause."><input id="u-note" className="input" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function SimControl({ speed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(body) {
    setBusy(true); setError('');
    try { await api('/api/admin/simulation', { method: 'POST', body }); await reloadSim(); window.location.reload(); } catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <div className="card card-pad row-between sim-control">
      <div><strong>Simulation clock</strong> <span className="muted small">Fleet movement runs {speed}x real time. Ticketing stays on real time.</span></div>
      <div className="row">
        {[1, 10, 60, 120].map((v) => <button key={v} type="button" className="chip" aria-pressed={speed === v} disabled={busy} onClick={() => send({ speed: v })}>{v}x</button>)}
        <Button size="small" variant="secondary" disabled={busy} onClick={() => send({ speed: 1, reset: true })}>Reset to real time</Button>
      </div>
      {error && <span className="small field-error">{error}</span>}
    </div>
  );
}

function BusCard({ bus, canEdit, canAssign, onEdit, onDetails, onAssign, onDelete, detailsHref }) {
  const meta = STATE_META[bus.state] || STATE_META.AVAILABLE;
  const trip = bus.current_trip;
  const alarming = bus.state === 'ACCIDENT' || bus.state === 'BREAKDOWN';
  const idle = bus.status === 'ACTIVE' && !trip && !bus.next_trip;
  const nextDepMs = bus.next_trip ? new Date(bus.next_trip.departure_at).getTime() : null;
  const onBreak = Boolean(!trip && bus.next_trip && nextDepMs && nextDepMs - Date.now() <= 2 * 3600000 && nextDepMs > Date.now());
  return (
    <article className={`card fleet-card fleet-${bus.state.toLowerCase()}`}>
      {bus.image_url ? (
        <div className="fleet-media">
          <img className="fleet-img" src={bus.image_url} alt={`${bus.name} ${bus.code}`} loading="lazy" referrerPolicy="no-referrer" />
          <div className="fleet-media-overlay">
            <code className="code">{bus.code}</code>
            <Badge tone={onBreak && bus.state === 'AVAILABLE' ? 'warn' : meta.tone}>
              {alarming && <TriangleAlert size={12} aria-hidden="true" />}
              {onBreak && bus.state === 'AVAILABLE' ? 'On break' : meta.label}
            </Badge>
          </div>
        </div>
      ) : (
        <div className="fleet-banner">
          <div className="row">
            <span className="fleet-banner-icon" aria-hidden="true"><Bus size={18} /></span>
            <code className="code">{bus.code}</code>
          </div>
          <Badge tone={onBreak && bus.state === 'AVAILABLE' ? 'warn' : meta.tone}>
            {alarming && <TriangleAlert size={12} aria-hidden="true" />}
            {onBreak && bus.state === 'AVAILABLE' ? 'On break' : meta.label}
          </Badge>
        </div>
      )}

      <div className="fleet-body stack-s">
        <div className="stack-xs">
          <div className="row-between fleet-title-row">
            <strong className="fleet-name">{bus.name}</strong>
            <Badge tone="info">{COACH_LABEL[bus.bus_type] || bus.bus_type}</Badge>
          </div>
          <div className="muted small">
            {bus.reg_no}{bus.operator ? ` · ${bus.operator}` : ''}{bus.capacity ? ` · ${bus.capacity} seats` : ''}
          </div>
        </div>

        {trip ? (
          <div className="fleet-trip stack-s">
            <div className="row-between small">
              <span className="row"><MapPin size={14} aria-hidden="true" /> <strong>{trip.origin} → {trip.destination}</strong></span>
              {bus.sim_delay_min > 0 && <Badge tone="warn">+{formatDuration(bus.sim_delay_min)} late</Badge>}
            </div>
            <RouteTrack trip={trip} state={bus.state} conditionAt={bus.condition_updated_at} conditionNote={bus.condition_note} />
            <div className="small">
              {bus.sim_eta_at ? (
                <>
                  <Until at={bus.sim_eta_at} prefix="Est. arrives in" doneLabel="arriving" />{' '}
                  <span className="muted">· {bus.sim_speed_kmh} km/h · was {formatTime(bus.sim_scheduled_arrival_at)}</span>
                </>
              ) : (
                <>
                  <Until at={trip.arrival_at} prefix="Arrives in" doneLabel="arriving" /> <span className="muted">· free {formatDateTime(trip.arrival_at)}</span>
                </>
              )}
            </div>
          </div>
        ) : bus.next_trip ? (
          <div className={`fleet-next small stack-xs${bus.next_trip.dep_delay_min > 0 ? ' fleet-note-alert' : onBreak ? ' fleet-on-break' : ''}`}>
            <div className="row-between">
              <strong className="fleet-next-route">{bus.next_trip.origin} → {bus.next_trip.destination}</strong>
              <span className={onBreak ? 'strong' : 'muted'}>{onBreak ? 'Turnaround break' : 'Next trip'}</span>
            </div>
            <span className="muted">{formatDateTime(bus.next_trip.departure_at)} · <Until at={bus.next_trip.departure_at} prefix="departs in" /></span>
            {bus.next_trip.dep_delay_min > 0 && (
              <strong className="delay-text">Delayed {formatDuration(bus.next_trip.dep_delay_min)} (was {formatTime(bus.next_trip.scheduled_departure_at)}){bus.next_trip.waiting_for_bus ? ': waiting for previous trip' : ''}</strong>
            )}
          </div>
        ) : (
          <div className="fleet-idle small">
            <span className="muted">Parked · no trips scheduled</span>
            {canAssign && idle && (
              <Button size="small" variant="ghost" className="fleet-assign-link" onClick={() => onAssign(bus)}>
                <CalendarPlus size={14} aria-hidden="true" /> Assign
              </Button>
            )}
          </div>
        )}

        {bus.condition !== 'NORMAL' && !trip && (
          <div className="small fleet-note">{bus.condition_note || 'No details given'} <span className="muted">· updated {bus.condition_updated_at ? formatDateTime(bus.condition_updated_at) : ''}</span></div>
        )}

        {canEdit && (
          <div className="fleet-actions">
            <div className="fleet-actions-primary">
              <Link href={detailsHref(bus.id)} className="btn btn-secondary btn-small">Details</Link>
              <Button size="small" variant="secondary" onClick={() => onEdit(bus)}>Status</Button>
              {canAssign && bus.status === 'ACTIVE' && !idle && (
                <Button size="small" variant="secondary" onClick={() => onAssign(bus)}>Assign</Button>
              )}
            </div>
            <div className="fleet-actions-secondary">
              <Button size="small" variant="ghost" onClick={() => onDetails(bus)}>Edit</Button>
              <Button size="small" variant="ghost" className="btn-danger-ghost" onClick={() => onDelete(bus)}>Delete</Button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export default function FleetBoard({ endpoint, patchUrl, admin = false }) {
  const sim = useSim();
  const toast = useToast();
  const state = useLive(endpoint, { interval: sim.speed > 1 ? 5000 : 60000 });
  const load = (quiet) => (quiet ? state.refresh() : state.reload());
  const [editing, setEditing] = useState(null);
  const [details, setDetails] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [coachClass, setCoachClass] = useState('ALL');
  const [query, setQuery] = useState('');

  const buses = useMemo(() => state.data?.buses || [], [state.data]);
  const classes = useMemo(() => [...new Set(buses.map((b) => b.bus_type).filter(Boolean))], [buses]);
  const stats = useMemo(() => {
    const counts = buses.reduce((m, b) => ({ ...m, [b.state]: (m[b.state] || 0) + 1 }), {});
    const idleCount = buses.filter((b) => b.status === 'ACTIVE' && !b.current_trip && !b.next_trip).length;
    const activeTrips = buses.filter((b) => Boolean(b.current_trip)).length;
    const alerts = (counts.ACCIDENT || 0) + (counts.BREAKDOWN || 0) + (counts.IN_TRAFFIC || 0);
    return { counts, idleCount, activeTrips, alerts };
  }, [buses]);

  if (state.loading) return <div className="grid-cards fleet-grid">{[0, 1, 2].map((i) => <div key={i} className="card card-pad"><Skeleton lines={5} /></div>)}</div>;
  if (state.error) return <ErrorState error={state.error} onRetry={() => load(false)} />;
  if (!buses.length) return <EmptyState icon={Bus} title="No buses yet">Add a bus to see it here.</EmptyState>;

  const q = query.trim().toLowerCase();
  const shown = buses.filter((b) => {
    const matchState = filter === 'ALL'
      || (filter === 'IDLE' ? (b.status === 'ACTIVE' && !b.current_trip && !b.next_trip) : b.state === filter);
    const matchClass = coachClass === 'ALL' || b.bus_type === coachClass;
    const matchQuery = !q || `${b.reg_no} ${b.code} ${b.name} ${b.operator || ''}`.toLowerCase().includes(q);
    return matchState && matchClass && matchQuery;
  });

  return (
    <div className="stack">
      {admin && <SimControl speed={sim.speed} />}

      <div className="kpi-row">
        <Stat icon={Bus} tone="info" label="Total fleet" value={buses.length} hint={`${classes.length} coach class${classes.length === 1 ? '' : 'es'}`} />
        <Stat icon={CheckCircle2} tone="ok" label="Available" value={stats.counts.AVAILABLE || 0} hint={`${stats.idleCount} with no trips`} />
        <Stat icon={Navigation} tone="brand" label="On trip" value={stats.activeTrips} hint="Currently running" />
        <Stat icon={TriangleAlert} tone={stats.alerts ? 'danger' : 'warn'} label="Traffic / alerts" value={stats.alerts} hint={stats.alerts ? 'Needs attention' : 'All clear'} />
      </div>

      <div className="card card-pad stack-s fleet-controls">
        <div className="toolbar toolbar-plain">
          <label className="search-box">
            <Search size={16} aria-hidden="true" />
            <input type="search" className="table-search-input" placeholder="Search registration, code, name or operator" aria-label="Search buses" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {classes.length > 1 && (
            <select className="select toolbar-select" aria-label="Filter by coach class" value={coachClass} onChange={(e) => setCoachClass(e.target.value)}>
              <option value="ALL">All classes</option>
              {classes.map((c) => <option key={c} value={c}>{COACH_LABEL[c] || c}</option>)}
            </select>
          )}
          <Button variant="secondary" size="small" onClick={() => { load(true); toast.info('Fleet status refreshed.'); }}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </Button>
          <span className="toolbar-count muted small">{shown.length} of {buses.length} buses</span>
        </div>

        <div className="row-between fleet-filter-row">
          <div className="preset-row" role="tablist" aria-label="Filter by status">
            <button type="button" className="chip chip-sm" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>All {buses.length}</button>
            {stats.idleCount > 0 && (
              <button type="button" className="chip chip-sm" aria-pressed={filter === 'IDLE'} onClick={() => setFilter('IDLE')}>Idle (no trips) {stats.idleCount}</button>
            )}
            {Object.entries(STATE_META).filter(([k]) => stats.counts[k]).map(([k, m]) => (
              <button type="button" key={k} className="chip chip-sm" aria-pressed={filter === k} onClick={() => setFilter(k)}>{m.label} {stats.counts[k]}</button>
            ))}
          </div>
          <span className="muted small live-stamp">
            <span className="live-dot" aria-hidden="true" />
            Live · every {sim.speed > 1 ? `5s (${sim.speed}x sim)` : '1m'}
            {state.updatedAt ? ` · ${state.updatedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
          </span>
        </div>
      </div>

      {!shown.length ? (
        <EmptyState icon={Bus} title="No buses match your filters">Clear the search or status filter to see your fleet.</EmptyState>
      ) : (
        <div className="grid-cards fleet-grid">
          {shown.map((b) => (
            <BusCard
              key={b.id}
              bus={b}
              canEdit
              canAssign={!admin}
              onEdit={setEditing}
              onDetails={setDetails}
              onAssign={(bus) => setAssigning({ ...bus, busType: bus.bus_type, regNo: bus.reg_no })}
              onDelete={setRemoving}
              detailsHref={(id) => `${admin ? '/admin' : '/operator'}/buses/${id}`}
            />
          ))}
        </div>
      )}

      {details && <EditBusModal bus={details} patchUrl={patchUrl} onClose={() => setDetails(null)} onDone={() => { setDetails(null); toast.success('Bus details updated.'); load(true); }} />}
      {assigning && <AssignBusModal bus={assigning} onClose={() => setAssigning(null)} onDone={(n) => { setAssigning(null); toast.success(`${n} trip${n === 1 ? '' : 's'} assigned to ${assigning.name}.`); load(true); }} />}
      {removing && <ConfirmModal title={`Delete ${removing.code}?`} message={`${removing.name} (${removing.reg_no}) and its unsold trips will be removed. This cannot be undone. A bus with bookings cannot be deleted: set it Off duty instead.`}
        onClose={() => setRemoving(null)} onConfirm={async () => { await api(patchUrl(removing.id), { method: 'DELETE' }); setRemoving(null); toast.success(`${removing.name} deleted.`); load(true); }} />}
      {editing && <UpdateModal bus={editing} patchUrl={patchUrl} admin={admin} onClose={() => setEditing(null)} onDone={() => { setEditing(null); toast.success('Bus status updated.'); load(true); }} />}
    </div>
  );
}
