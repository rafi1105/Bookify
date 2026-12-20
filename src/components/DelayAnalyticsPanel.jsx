import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, Clock, Route, Sparkles, TrendingUp } from 'lucide-react';
import { Badge, ErrorState, Skeleton } from './ui.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatDuration } from '../lib/format.js';

const RISK_TONE = { HIGH: 'danger', MODERATE: 'warn', LOW: 'ok' };

export default function DelayAnalyticsPanel({ endpoint, admin = false }) {
  const toast = useToast();
  const { loading, error, data, reload } = useApi(endpoint);
  const [tab, setTab] = useState('routes');
  const [q, setQ] = useState('');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [busyRoute, setBusyRoute] = useState('');

  async function applyRecommendedDuration(r) {
    setBusyRoute(r.key);
    try {
      const res = await api(endpoint, {
        method: 'PATCH',
        body: { origin: r.origin, destination: r.destination, durationMin: r.recommendedDurationMin },
      });
      toast.success(`Updated ${res.corridor} approved duration to ${formatDuration(res.durationMin)} (${res.updatedCount} route rule${res.updatedCount === 1 ? '' : 's'}).`);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyRoute('');
    }
  }

  const routes = useMemo(() => {
    const list = data?.routeInsights || [];
    const term = q.trim().toLowerCase();
    if (!term) return list;
    return list.filter((r) =>
      r.routeName.toLowerCase().includes(term) ||
      r.operators?.some((o) => o.toLowerCase().includes(term))
    );
  }, [data, q]);

  const buses = useMemo(() => {
    const list = data?.busScorecards || [];
    const term = q.trim().toLowerCase();
    return list.filter((b) => {
      if (riskFilter !== 'ALL' && b.risk !== riskFilter) return false;
      if (!term) return true;
      return `${b.code} ${b.name} ${b.regNo} ${b.vendorName} ${b.worstRoute}`.toLowerCase().includes(term);
    });
  }, [data, q, riskFilter]);

  if (loading) return <section className="card card-pad"><Skeleton lines={6} /></section>;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const s = data.summary || {};

  return (
    <section className="card card-pad stack delay-ml-panel" aria-label="ML Delay and Timing Analytics">
      <div className="row-between delay-ml-head">
        <div className="stack-xs">
          <div className="row">
            <span className="advisor-icon" aria-hidden="true"><Sparkles size={16} /></span>
            <h3>ML Delay &amp; Timetable Intelligence</h3>
            <Badge tone="info">Z-Score + WMA</Badge>
          </div>
          <p className="muted small">
            {admin
              ? 'Cross-operator analysis of recurring highway traffic, actual vs. scheduled duration, and ML timetable recommendations.'
              : 'Track which buses are repeatedly late, pinpoint peak delay routes, and adjust trip duration or turnaround breaks.'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-small" onClick={reload}>Refresh analysis</button>
      </div>

      <div className="delay-kpi-grid">
        <div className="delay-kpi">
          <span className="small muted"><Clock size={13} aria-hidden="true" /> Avg delay</span>
          <strong>{s.avgDelayMin > 0 ? `+${s.avgDelayMin}m` : '0m'}</strong>
          <span className="small muted">Across {s.totalTrips || 0} trips</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><Activity size={13} aria-hidden="true" /> On-time rate</span>
          <strong>{s.onTimeRate ?? 100}%</strong>
          <span className="small muted">{s.lateTrips || 0} trips delayed ≥15m</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><AlertTriangle size={13} aria-hidden="true" /> High-risk buses</span>
          <strong>{s.highRiskBuses || 0}</strong>
          <span className="small muted">Need duration/break tuning</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><TrendingUp size={13} aria-hidden="true" /> Avg buffer needed</span>
          <strong>{s.avgExtraNeededMin > 0 ? `+${s.avgExtraNeededMin}m` : '0m'}</strong>
          <span className="small muted">Across {s.routesAnalyzed || 0} routes</span>
        </div>
      </div>

      {data.windowStats?.length > 0 && (
        <div className="delay-window-strip" aria-label="Average delay by departure window">
          {data.windowStats.map((w) => (
            <div key={w.id} className="delay-window-chip">
              <span className="small muted">{w.short}</span>
              <strong>{w.avgDelayMin > 0 ? `+${w.avgDelayMin}m` : '0m'}</strong>
              <span className="small muted">{w.trips} trip{w.trips === 1 ? '' : 's'}</span>
            </div>
          ))}
        </div>
      )}

      <div className="row-between delay-ml-controls">
        <div className="delay-tabs" role="tablist" aria-label="Delay analytics view">
          <button type="button" role="tab" aria-selected={tab === 'routes'} className={`delay-tab${tab === 'routes' ? ' is-active' : ''}`} onClick={() => setTab('routes')}>
            <Route size={14} aria-hidden="true" /> Route timing ({data.routeInsights?.length || 0})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'buses'} className={`delay-tab${tab === 'buses' ? ' is-active' : ''}`} onClick={() => setTab('buses')}>
            <AlertTriangle size={14} aria-hidden="true" /> Bus late report ({data.busScorecards?.length || 0})
          </button>
        </div>
        <div className="row delay-filters">
          {tab === 'buses' && (
            <select className="select select-small" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)} aria-label="Filter by risk">
              <option value="ALL">All risk levels</option>
              <option value="HIGH">High risk</option>
              <option value="MODERATE">Moderate risk</option>
              <option value="LOW">Low risk</option>
            </select>
          )}
          <input
            type="search"
            className="input delay-search"
            placeholder={admin ? 'Filter route, bus or operator...' : 'Filter route or bus...'}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Filter delay report"
          />
        </div>
      </div>

      {tab === 'routes' ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Route</th>
                {admin && <th>Operators</th>}
                <th>Scheduled avg</th>
                <th>Actual / est. avg</th>
                <th>Traffic hit %</th>
                <th>Peak delay window</th>
                <th>ML recommended duration</th>
              </tr>
            </thead>
            <tbody>
              {routes.length ? routes.map((r) => (
                <tr key={r.key}>
                  <td>
                    <strong>{r.routeName}</strong>
                    <div className="small muted">{r.distanceKm} km · {r.trips} trips</div>
                  </td>
                  {admin && <td className="small">{r.operatorCount} ({r.operators.slice(0, 2).join(', ')}{r.operatorCount > 2 ? '…' : ''})</td>}
                  <td>{formatDuration(r.avgScheduledMin)}</td>
                  <td>
                    <strong>{formatDuration(r.actualAvgMin)}</strong>
                    {r.avgDelayMin > 0 && <div className="small delay-text">+{r.avgDelayMin}m avg · max +{r.maxDelayMin}m</div>}
                  </td>
                  <td>
                    <Badge tone={r.trafficPct >= 60 ? 'danger' : r.trafficPct >= 30 ? 'warn' : 'ok'}>{r.trafficPct}%</Badge>
                  </td>
                  <td className="small">
                    <div>Worst: <strong>{r.worstWindow}</strong></div>
                    <div className="muted">Best: {r.bestWindow}</div>
                  </td>
                  <td>
                    <strong className="delay-rec-dur">{formatDuration(r.recommendedDurationMin)}</strong>
                    {r.extraNeededMin > 0
                      ? <div className="small saving-text">Add +{r.extraNeededMin}m buffer</div>
                      : <div className="small muted">Schedule looks accurate</div>}
                    {admin && r.extraNeededMin > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-small"
                        disabled={busyRoute === r.key}
                        onClick={() => applyRecommendedDuration(r)}
                      >
                        {busyRoute === r.key ? 'Saving…' : 'Apply 2-way'}
                      </button>
                    )}
                  </td>
                </tr>
              )) : (
                <tr><td colSpan={admin ? 7 : 6} className="muted small">No matching routes found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Bus</th>
                <th>Risk / Z-score</th>
                <th>Late %</th>
                <th>Avg / max delay</th>
                <th>Worst route</th>
                <th>ML recommendation</th>
              </tr>
            </thead>
            <tbody>
              {buses.length ? buses.map((b) => (
                <tr key={b.busId || b.code}>
                  <td>
                    <strong>{b.name}</strong>
                    <div className="small muted">{b.code}{admin && b.vendorName ? ` · ${b.vendorName}` : ''}</div>
                  </td>
                  <td>
                    <Badge tone={RISK_TONE[b.risk] || 'ok'}>{b.risk}</Badge>
                    <div className="small muted">z = {b.zScore > 0 ? `+${b.zScore}` : b.zScore}</div>
                  </td>
                  <td>
                    <strong>{b.latePct}%</strong>
                    <div className="small muted">{b.lateTrips}/{b.trips} trips</div>
                  </td>
                  <td>
                    <strong>+{b.avgDelayMin}m</strong>
                    <div className="small muted">trend +{b.trendDelayMin}m · max +{b.maxDelayMin}m</div>
                  </td>
                  <td className="small">
                    <div>{b.worstRoute}</div>
                    <div className="muted">Peak: {b.worstWindow}</div>
                  </td>
                  <td className="small delay-rec-cell">{b.recommendation}</td>
                </tr>
              )) : (
                <tr><td colSpan={6} className="muted small">No buses match this filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
