import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bus, Sparkles, TrendingUp } from 'lucide-react';
import { Badge, EmptyState, ErrorState, Skeleton, Stat } from './ui.jsx';
import { useApi } from '../lib/useApi.js';
import { COACH_LABEL, formatBDT } from '../lib/format.js';

const PRIORITY_META = {
  HIGH: { label: 'High impact', tone: 'danger' },
  MEDIUM: { label: 'Recommended', tone: 'warn' },
  TIP: { label: 'Opportunity', tone: 'info' },
};

const HEALTH_META = {
  HIGH: { label: 'Top earner', tone: 'ok' },
  HEALTHY: { label: 'Healthy', tone: 'brand' },
  LOW: { label: 'Low revenue', tone: 'danger' },
  UNSCHEDULED: { label: 'Unscheduled', tone: 'warn' },
  IDLE: { label: 'Idle bus', tone: 'warn' },
  OFF_DUTY: { label: 'Off duty', tone: '' },
};

export default function AdvisorPanel({ compact = false }) {
  const { loading, error, data, reload } = useApi('/api/operator/advisor');
  const [busFilter, setBusFilter] = useState('ALL');

  const buses = useMemo(() => data?.buses || [], [data]);
  const shownBuses = useMemo(() => {
    if (busFilter === 'ATTENTION') return buses.filter((b) => ['LOW', 'IDLE', 'UNSCHEDULED'].includes(b.health));
    if (busFilter === 'LOW') return buses.filter((b) => b.health === 'LOW');
    if (busFilter === 'IDLE') return buses.filter((b) => ['IDLE', 'UNSCHEDULED'].includes(b.health));
    if (busFilter === 'HIGH') return buses.filter((b) => b.health === 'HIGH');
    return buses;
  }, [buses, busFilter]);

  if (loading && !data) return <div className="card card-pad"><Skeleton lines={5} /></div>;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const { summary, recommendations } = data;
  const shownRecs = compact ? recommendations.slice(0, 4) : recommendations;

  return (
    <section className="card card-pad stack advisor-panel" aria-label="AI revenue and fleet advisor">
      <div className="row-between advisor-head">
        <div className="stack-xs">
          <div className="row">
            <span className="advisor-icon" aria-hidden="true"><Sparkles size={18} /></span>
            <h2>AI revenue &amp; fleet advisor</h2>
            <Badge tone={summary.healthScore >= 70 ? 'ok' : summary.healthScore >= 40 ? 'warn' : 'danger'}>
              Score {summary.healthScore}/100
            </Badge>
          </div>
          <p className="muted small">Automated analysis of idle buses, low-occupancy trips, pricing headroom, and charter opportunities.</p>
        </div>
        {compact && (
          <Link href="/operator/analytics" className="btn btn-secondary btn-small">
            Full optimizer <ArrowRight size={14} aria-hidden="true" />
          </Link>
        )}
      </div>

      {!compact && (
        <div className="kpi-row">
          <Stat icon={Sparkles} tone={summary.healthScore >= 70 ? 'ok' : 'warn'} label="Fleet health" value={`${summary.healthScore}/100`} hint={`${Math.round(summary.fleetOccupancy * 100)}% avg occupancy`} />
          <Stat icon={Bus} tone="warn" label="Idle buses" value={summary.idleBuses} hint="No upcoming trips" />
          <Stat icon={TrendingUp} tone={summary.lowRevenueBuses ? 'danger' : 'ok'} label="Low revenue" value={summary.lowRevenueBuses} hint="Below 35% seats filled" />
          <Stat icon={TrendingUp} tone="brand" label="Est. uplift" value={formatBDT(summary.totalPotentialUplift)} hint="Potential extra sales" />
        </div>
      )}

      {!shownRecs.length ? (
        <EmptyState icon={Sparkles} title="Your fleet looks well balanced">
          Every active bus is scheduled and performing steadily. Check back after more trips finish.
        </EmptyState>
      ) : (
        <div className="advisor-rec-grid">
          {shownRecs.map((rec) => {
            const p = PRIORITY_META[rec.priority] || PRIORITY_META.TIP;
            return (
              <article key={rec.id} className={`advisor-rec advisor-rec-${rec.priority.toLowerCase()}`}>
                <div className="row-between">
                  <Badge tone={p.tone}>{p.label}</Badge>
                  {rec.estUplift > 0 && <span className="small saving-text strong">+{formatBDT(rec.estUplift)} est.</span>}
                </div>
                <strong className="advisor-rec-title">{rec.title}</strong>
                <p className="muted small advisor-rec-reason">{rec.reason}</p>
                <div className="advisor-rec-foot">
                  <Link href={rec.href} className="btn btn-secondary btn-small">
                    {rec.actionLabel} <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!compact && buses.length > 0 && (
        <div className="stack-s advisor-scorecard">
          <div className="row-between advisor-scorecard-head">
            <h3>Bus performance scorecard</h3>
            <div className="preset-row" role="tablist" aria-label="Filter buses">
              {[
                ['ALL', `All (${buses.length})`],
                ['ATTENTION', 'Needs attention'],
                ['IDLE', `Idle (${summary.idleBuses})`],
                ['LOW', `Low revenue (${summary.lowRevenueBuses})`],
                ['HIGH', 'Top earners'],
              ].map(([id, label]) => (
                <button key={id} type="button" className="chip chip-sm" aria-pressed={busFilter === id} onClick={() => setBusFilter(id)}>{label}</button>
              ))}
            </div>
          </div>
          {!shownBuses.length ? (
            <p className="muted small">No buses in this category.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Bus</th>
                    <th>Class</th>
                    <th>Upcoming</th>
                    <th>Occupancy</th>
                    <th>Revenue (30d)</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {shownBuses.map((b) => {
                    const hm = HEALTH_META[b.health] || HEALTH_META.HEALTHY;
                    return (
                      <tr key={b.id}>
                        <td>
                          <strong>{b.name}</strong>
                          <div className="muted small">{b.regNo} · <code className="code">{b.code}</code></div>
                        </td>
                        <td>{COACH_LABEL[b.busType] || b.busType}</td>
                        <td>{b.upcomingTrips}</td>
                        <td>
                          <div className="sold-cell">
                            <span className="small"><strong>{Math.round(b.occupancy * 100)}%</strong> ({b.seatsSold}/{b.seatsOffered})</span>
                            <progress className="sold-bar" max="1" value={b.occupancy} />
                          </div>
                        </td>
                        <td><strong>{formatBDT(b.revenue)}</strong>{b.pastTrips > 0 && <div className="muted small">{formatBDT(b.revPerTrip)} / trip</div>}</td>
                        <td><Badge tone={hm.tone}>{hm.label}</Badge></td>
                        <td className="right">
                          <Link href={`/operator/buses/${b.id}`} className="btn btn-ghost btn-small">Open</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
