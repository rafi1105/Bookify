import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Clock, CheckCircle2, TriangleAlert } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Skeleton, Stat } from './ui.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { calculateDelayRecovery } from '../lib/delayRecovery.js';
import { formatDateTime, formatDuration } from '../lib/format.js';

// Dedicated Late & Delayed Trips comparison table:
// shows scheduled arrival vs. expected arrival, total delay, cause, and one-click break adjustment.
export default function DelayedTripsPanel({ endpoint = '/api/operator/trips?scope=upcoming', adjustEndpoint = '/api/operator/incidents', showAlertsLink = true }) {
  const toast = useToast();
  const { loading, error, data, reload } = useApi(endpoint);
  const [busyId, setBusyId] = useState('');

  const delayed = useMemo(() => {
    const rows = data?.trips || [];
    return rows
      .filter((t) => Number(t.depDelayMin || 0) + Number(t.trafficDelayMin || 0) > 0 && t.status !== 'CANCELLED')
      .map((t) => {
        const delayMin = Number(t.depDelayMin || 0) + Number(t.trafficDelayMin || 0);
        const estArrMs = new Date(t.arrivalAt).getTime();
        const schedArrIso = new Date(estArrMs - delayMin * 60000).toISOString();
        const recovery = calculateDelayRecovery({ delayMin, breakMin: 60 });
        return {
          ...t,
          delayMin,
          schedArrIso,
          recovery,
        };
      })
      .sort((a, b) => b.delayMin - a.delayMin);
  }, [data]);

  const stats = useMemo(() => {
    const count = delayed.length;
    const totalDelay = delayed.reduce((s, t) => s + t.delayMin, 0);
    const avgDelay = count ? Math.round(totalDelay / count) : 0;
    const recoverable = delayed.filter((t) => t.recovery.canFullyRecover).length;
    return { count, totalDelay, avgDelay, recoverable };
  }, [delayed]);

  async function cutBreak(t) {
    setBusyId(t.id);
    try {
      const res = await api(adjustEndpoint, {
        method: 'POST',
        body: { action: 'ABSORB_BREAK', tripId: t.id, breakMin: 60 },
      });
      if (res.remainingDelayMin > 0) {
        toast.warn(`Absorbed ${res.absorbedMin}m from 1h break. ${res.remainingDelayMin}m delay remains — consider swapping a standby bus.`);
      } else {
        toast.success(`Recovered full ${res.absorbedMin}m delay for ${t.bus} (${res.remainingBreakMin}m break remaining).`);
      }
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId('');
    }
  }

  if (loading && !data) return <div className="card card-pad"><Skeleton lines={4} /></div>;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <section className="card card-pad stack" aria-label="Late and delayed buses report">
      <div className="row-between">
        <div className="stack-xs">
          <div className="row">
            <Clock size={18} aria-hidden="true" />
            <h2>Late &amp; delayed buses</h2>
            <Badge tone={stats.count ? 'danger' : 'ok'}>{stats.count} late</Badge>
          </div>
          <p className="muted small">Compare scheduled arrival vs. expected arrival time, and adjust delays using the 1-hour turnaround break.</p>
        </div>
        {showAlertsLink && <Link href="/operator/alerts" className="btn btn-secondary btn-small">Open Alerts</Link>}
      </div>

      {stats.count > 0 && (
        <div className="kpi-row">
          <Stat icon={TriangleAlert} tone="danger" label="Late buses" value={stats.count} />
          <Stat icon={Clock} tone="warn" label="Total delay" value={formatDuration(stats.totalDelay)} />
          <Stat icon={Clock} tone="info" label="Avg delay" value={formatDuration(stats.avgDelay)} />
          <Stat icon={CheckCircle2} tone="ok" label="Recoverable (1h break)" value={stats.recoverable} hint="Delay ≤ 60 min" />
        </div>
      )}

      {!delayed.length ? (
        <EmptyState icon={CheckCircle2} title="All upcoming buses are on time">
          No delayed departures or traffic-impacted arrivals right now.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Bus &amp; route</th>
                <th>Scheduled arrival</th>
                <th>Expected arrival</th>
                <th>Late by</th>
                <th>Adjustment</th>
              </tr>
            </thead>
            <tbody>
              {delayed.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.bus}</strong> <span className="muted small">({t.regNo})</span>
                    <div className="small muted">{t.origin} → {t.destination}</div>
                  </td>
                  <td className="nowrap">{formatDateTime(t.schedArrIso)}</td>
                  <td className="nowrap"><strong>{formatDateTime(t.arrivalAt)}</strong></td>
                  <td className="nowrap">
                    <Badge tone={t.recovery.needsBusSwap ? 'danger' : 'warn'}>+{formatDuration(t.delayMin)}</Badge>
                    {t.delayCause && <div className="small muted">{t.delayCause.replace(/_/g, ' ')}</div>}
                  </td>
                  <td className="nowrap">
                    <div className="row">
                      <Button
                        size="small"
                        variant={t.recovery.canFullyRecover ? 'primary' : 'secondary'}
                        disabled={busyId === t.id}
                        onClick={() => cutBreak(t)}
                      >
                        {busyId === t.id ? 'Adjusting…' : `Cut ${t.recovery.absorbedMin}m break`}
                      </Button>
                      {t.recovery.needsBusSwap && (
                        <Link href="/operator/alerts" className="btn btn-ghost btn-small">Swap bus</Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
