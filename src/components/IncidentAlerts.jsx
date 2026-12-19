import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { AlertTriangle, Bus, CheckCircle2, MapPin, Phone, RefreshCw } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from './ui.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useLive } from '../lib/useLive.js';
import { BREAK_OPTIONS, calculateDelayRecovery } from '../lib/delayRecovery.js';
import { COACH_LABEL, formatDateTime, formatDuration } from '../lib/format.js';

// Shared sticky incident watcher for OperatorShell and AdminShell.
// Fires a sticky warning toast (user-close only) once per incident ID and keeps a top alert banner visible.
export function IncidentBanner({ endpoint, alertsHref, admin = false }) {
  const { pathname } = useRouter();
  const toast = useToast();
  const { data } = useLive(endpoint, { interval: 15000 });
  const seen = useRef(new Set());
  const onAlertsPage = pathname === alertsHref;

  const incidents = data?.incidents || [];
  const criticalCount = data?.criticalCount || 0;
  const trafficCount = data?.trafficCount || 0;

  useEffect(() => {
    if (onAlertsPage) return;
    for (const inc of incidents) {
      const key = `${inc.busId}-${inc.kind}`;
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      const who = admin ? `${inc.vendorName} · ` : '';
      const route = inc.currentTrip
        ? `${inc.currentTrip.origin} → ${inc.currentTrip.destination}`
        : inc.nextTrip
          ? `${inc.nextTrip.origin} → ${inc.nextTrip.destination}`
          : 'parked';
      toast.warn(
        `${inc.label}: ${who}${inc.busName} (${inc.regNo}) on ${route}${inc.delayMin ? ` · ${inc.delayMin} min late` : ''}.`,
      );
    }
  }, [incidents, admin, toast, onAlertsPage]);

  if (!incidents.length || onAlertsPage) return null;

  const parts = [];
  if (criticalCount) parts.push(`${criticalCount} accident/breakdown`);
  if (trafficCount) parts.push(`${trafficCount} in heavy traffic`);

  return (
    <div className={`sticky-incident-bar ${criticalCount ? 'is-critical' : 'is-traffic'}`} role="alert">
      <div className="row">
        <AlertTriangle size={18} aria-hidden="true" />
        <span>
          <strong>Active fleet alert:</strong> {parts.join(' · ')}.{' '}
          <Link href={alertsHref}>Open Alerts to manage &amp; reassign buses</Link>
        </span>
      </div>
      <Badge tone={criticalCount ? 'danger' : 'warn'}>{incidents.length} active</Badge>
    </div>
  );
}

// Detailed incident response board used on both /operator/alerts and /admin/alerts.
export default function IncidentBoard({ endpoint, busPatchUrl, admin = false }) {
  const toast = useToast();
  const { loading, error, data, reload } = useLive(endpoint, { interval: 15000 });
  const [busyKey, setBusyKey] = useState('');
  const [breakByBus, setBreakByBus] = useState({});

  async function absorbBreak(inc, breakMin) {
    if (!inc.affectedTripId) return;
    setBusyKey(`brk-${inc.busId}`);
    try {
      const res = await api(endpoint, {
        method: 'POST',
        body: { action: 'ABSORB_BREAK', tripId: inc.affectedTripId, breakMin },
      });
      if (res.remainingDelayMin > 0) {
        toast.warn(`Absorbed ${res.absorbedMin}m from break. ${res.remainingDelayMin}m delay still remains — consider swapping a standby bus.`);
      } else {
        toast.success(`Recovered full ${res.absorbedMin}m delay using break (${res.remainingBreakMin}m break remaining).`);
      }
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyKey('');
    }
  }

  async function resolveIncident(inc) {
    setBusyKey(`res-${inc.busId}`);
    try {
      await api(busPatchUrl(inc.busId), {
        method: 'PATCH',
        body: { condition: 'NORMAL', note: 'Incident resolved and marked back to normal.' },
      });
      toast.success(`${inc.busName} marked back to normal.`);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyKey('');
    }
  }

  async function swapBus(inc, standby) {
    if (!inc.affectedTripId) return;
    setBusyKey(`swap-${inc.busId}-${standby.id}`);
    try {
      await api(endpoint, {
        method: 'POST',
        body: {
          tripId: inc.affectedTripId,
          newBusId: standby.id,
          markOldOffDuty: inc.severity === 'CRITICAL',
        },
      });
      toast.success(`Swapped trip to standby bus ${standby.name} (${standby.regNo}).`);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyKey('');
    }
  }

  if (loading && !data) return <Skeleton lines={5} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const incidents = data?.incidents || [];

  if (!incidents.length) {
    return (
      <EmptyState icon={CheckCircle2} title="No active accidents or heavy traffic alerts">
        All active buses are currently reporting normal road conditions.
      </EmptyState>
    );
  }

  return (
    <section className="stack" aria-label="Active incidents">
      <div className="row-between">
        <div className="row">
          <h2>Active incidents</h2>
          {data.criticalCount > 0 && <Badge tone="danger">{data.criticalCount} critical</Badge>}
          {data.trafficCount > 0 && <Badge tone="warn">{data.trafficCount} traffic</Badge>}
        </div>
        <Button size="small" variant="secondary" onClick={reload}>
          <RefreshCw size={14} aria-hidden="true" /> Refresh
        </Button>
      </div>

      {incidents.map((inc) => {
        const trip = inc.currentTrip || inc.nextTrip;
        const critical = inc.severity === 'CRITICAL';
        return (
          <article key={inc.id} className={`card incident-card ${critical ? 'incident-critical' : 'incident-traffic'}`}>
            <div className="incident-card-head">
              <div className="stack-xs">
                <div className="row incident-title-row">
                  <Badge tone={critical ? 'danger' : 'warn'}>{inc.label}</Badge>
                  <strong className="incident-bus-title">{inc.busName}</strong>
                  <code className="code">{inc.busCode}</code>
                  <span className="muted small">{inc.regNo} · {COACH_LABEL[inc.busType] || inc.busType}</span>
                </div>
                <span className="muted small">
                  {admin && <><strong>{inc.vendorName}</strong>{inc.vendorPhone ? <> · <Phone size={12} aria-hidden="true" /> {inc.vendorPhone}</> : null} · </>}
                  {inc.speedKmh != null ? `Live speed ${inc.speedKmh} km/h · ` : ''}Updated {formatDateTime(inc.updatedAt)}
                </span>
              </div>
              <div className="row">
                <Link href={`${admin ? '/admin' : '/operator'}/buses/${inc.busId}`} className="btn btn-secondary btn-small">Open bus</Link>
                {!inc.simulatedTraffic && (
                  <Button size="small" variant="secondary" disabled={busyKey === `res-${inc.busId}`} onClick={() => resolveIncident(inc)}>
                    {busyKey === `res-${inc.busId}` ? 'Updating…' : 'Mark resolved'}
                  </Button>
                )}
              </div>
            </div>

            <div className="incident-body stack">
              {trip && (
                <div className="incident-timing-grid">
                  <div className="incident-timing-cell">
                    <span className="muted small">Route &amp; departure</span>
                    <strong>{trip.origin} → {trip.destination}</strong>
                    <span className="small muted">{formatDateTime(trip.departure_at)}</span>
                  </div>
                  <div className="incident-timing-cell">
                    <span className="muted small">Scheduled arrival</span>
                    <strong>{inc.scheduledArrivalAt ? formatDateTime(inc.scheduledArrivalAt) : '—'}</strong>
                    <span className="small muted">{inc.currentTrip ? 'Currently running' : 'Next scheduled'}</span>
                  </div>
                  <div className="incident-timing-cell">
                    <span className="muted small">Estimated arrival</span>
                    <strong>{inc.estimatedArrivalAt ? formatDateTime(inc.estimatedArrivalAt) : '—'}</strong>
                    {inc.delayMin > 0 ? <Badge tone={critical ? 'danger' : 'warn'}>+{formatDuration(inc.delayMin)} late</Badge> : <Badge tone="ok">On time</Badge>}
                  </div>
                </div>
              )}

              {inc.note && <p className="fleet-note small"><strong>Status note:</strong> {inc.note}</p>}

              {inc.affectedTripId && inc.delayMin > 0 && (() => {
                const selectedBreak = breakByBus[inc.busId] || 60;
                const rec = calculateDelayRecovery({ delayMin: inc.delayMin, breakMin: selectedBreak });
                return (
                  <div className="break-recovery-box stack-xs">
                    <div className="row-between">
                      <span className="small strong">Turnaround break &amp; delay recovery</span>
                      <Badge tone={rec.canFullyRecover ? 'ok' : rec.needsBusSwap ? 'danger' : 'warn'}>
                        {rec.canFullyRecover ? 'Fully recoverable' : rec.needsBusSwap ? 'Swap bus recommended' : 'Partial recovery'}
                      </Badge>
                    </div>
                    <div className="preset-row" aria-label="Scheduled break duration">
                      {BREAK_OPTIONS.map((opt) => (
                        <button
                          key={opt.min}
                          type="button"
                          className="chip chip-sm"
                          aria-pressed={selectedBreak === opt.min}
                          onClick={() => setBreakByBus((p) => ({ ...p, [inc.busId]: opt.min }))}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <p className="small muted">{rec.summary}</p>
                    <div className="row break-recovery-actions">
                      <Button
                        size="small"
                        variant={rec.canFullyRecover ? 'primary' : 'secondary'}
                        disabled={busyKey === `brk-${inc.busId}` || rec.absorbedMin === 0}
                        onClick={() => absorbBreak(inc, selectedBreak)}
                      >
                        {busyKey === `brk-${inc.busId}` ? 'Applying…' : `Cut ${rec.absorbedMin}m from break`}
                      </Button>
                      {inc.estimatedArrivalAt && rec.absorbedMin > 0 && (
                        <span className="small muted">
                          New est. arrival: <strong>{formatDateTime(new Date(Date.parse(inc.estimatedArrivalAt) - rec.absorbedMin * 60000).toISOString())}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {inc.affectedTripId && (
                <div className="stack-xs dispatch-section">
                  {inc.dispatchRecommendation && (
                    <div className={`dispatch-banner dispatch-banner-${inc.dispatchRecommendation.tone || 'warn'}`}>
                      <strong>{inc.dispatchRecommendation.title}</strong>
                      <span className="small">{inc.dispatchRecommendation.detail}</span>
                    </div>
                  )}
                  <span className="small strong">Same-class fleet feasibility analysis ({COACH_LABEL[inc.busType] || inc.busType})</span>
                  {!inc.replacements.length ? (
                    <p className="muted small">No other active same-class buses exist in this operator&apos;s fleet right now. Use turnaround break recovery or consider cancelling for full refunds.</p>
                  ) : (
                    <div className="dispatch-grid">
                      {inc.replacements.map((r) => {
                        const verdictTone = r.verdict === 'RECOMMENDED' ? 'ok' : r.verdict === 'TIGHT_BUFFER' ? 'warn' : 'danger';
                        const verdictLabel = r.verdict === 'RECOMMENDED' ? 'Recommended' : r.verdict === 'TIGHT_BUFFER' ? 'Tight buffer' : 'Conflict';
                        const canSwap = r.canSwap !== false;
                        return (
                          <div key={r.id} className={`dispatch-card dispatch-card-${verdictTone}`}>
                            <div className="dispatch-card-head">
                              <div className="dispatch-card-id">
                                <div className="dispatch-card-title">
                                  <Bus size={15} className="dispatch-bus-icon" aria-hidden="true" />
                                  <strong>{r.name}</strong>
                                </div>
                                <div className="dispatch-card-meta muted small">
                                  <Badge tone={verdictTone}>{verdictLabel}</Badge>
                                  <span>{r.regNo}</span>
                                  <span aria-hidden="true">·</span>
                                  <code className="code">{r.code}</code>
                                </div>
                              </div>
                              <Button
                                size="small"
                                variant={r.verdict === 'RECOMMENDED' ? 'primary' : 'secondary'}
                                disabled={!canSwap || busyKey === `swap-${inc.busId}-${r.id}`}
                                onClick={() => swapBus(inc, r)}
                              >
                                {busyKey === `swap-${inc.busId}-${r.id}` ? 'Swapping…' : canSwap ? (r.verdict === 'TIGHT_BUFFER' ? 'Swap (caution)' : 'Swap bus') : 'Blocked'}
                              </Button>
                            </div>
                            {r.parkedTerminal && (
                              <div className={`dispatch-parked-row small${r.sameCity ? ' is-same' : ''}`}>
                                <MapPin size={14} aria-hidden="true" />
                                <span><strong>{r.sameCity ? 'Parked nearby:' : 'Parked at:'}</strong> {r.parkedTerminal}</span>
                              </div>
                            )}
                            {(r.deadheadMin != null || r.returnDeadheadMin != null || r.nextTrip) && (
                              <div className="dispatch-metrics">
                                <span className={`dispatch-pill${r.sameCity ? ' is-ok' : r.deadheadMin > 120 ? ' is-warn' : ''}`}>
                                  {r.sameCity ? 'Same city' : `Deadhead ${r.deadheadKm} km · ${formatDuration(r.deadheadMin)}`}
                                </span>
                                {r.onboardingMin > 0 && <span className="dispatch-pill">+{r.onboardingMin}m boarding</span>}
                                {r.tripDurationMin > 0 && <span className="dispatch-pill">Trip {formatDuration(r.tripDurationMin)}</span>}
                                {r.returnDeadheadMin > 0 && <span className="dispatch-pill">Return {r.returnDeadheadKm} km · {formatDuration(r.returnDeadheadMin)}</span>}
                                {r.trafficBufferMin > 0 && <span className="dispatch-pill">+{formatDuration(r.trafficBufferMin)} buffer</span>}
                              </div>
                            )}
                            {r.reason && <p className="small muted dispatch-reason">{r.reason}</p>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <details className="incident-protocol">
                <summary className="small strong">Recommended response protocol</summary>
                <ol className="incident-steps small muted">
                  {inc.steps.map((s) => <li key={s}>{s}</li>)}
                </ol>
              </details>
            </div>
          </article>
        );
      })}
    </section>
  );
}
