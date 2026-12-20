import { useMemo, useState } from 'react';
import { ArrowRightLeft, Bus, Clock, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from './ui.jsx';
import { useApi } from '../lib/useApi.js';
import { formatDateTime, formatDuration } from '../lib/format.js';

const ACTION_META = {
  INCIDENT_BUS_SWAPPED: { label: 'Proxy swap', tone: 'warn' },
  DELAY_BREAK_ABSORBED: { label: 'Break cut', tone: 'info' },
  ROUTE_DURATION_UPDATED: { label: 'Route time', tone: 'ok' },
};

export default function ProxyLogsView({ endpoint, admin = false }) {
  const { loading, error, data, reload } = useApi(endpoint);
  const [filter, setFilter] = useState('ALL');

  const items = useMemo(() => {
    const list = data?.items || [];
    if (filter === 'ALL') return list;
    return list.filter((i) => i.action === filter);
  }, [data, filter]);

  if (loading && !data) return <Skeleton lines={5} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const s = data?.summary || {};

  return (
    <section className="stack">
      <div className="delay-kpi-grid">
        <div className="delay-kpi">
          <span className="small muted"><ArrowRightLeft size={13} aria-hidden="true" /> Proxy swaps</span>
          <strong>{s.total || 0}</strong>
          <span className="small muted">Single-trip overrides</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><Clock size={13} aria-hidden="true" /> Active right now</span>
          <strong>{s.activeCount || 0}</strong>
          <span className="small muted">Highlighted purple on map</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><SlidersHorizontal size={13} aria-hidden="true" /> Break recoveries</span>
          <strong>{s.breakCuts || 0}</strong>
          <span className="small muted">Logged delay adjustments</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><Bus size={13} aria-hidden="true" /> Total events logged</span>
          <strong>{s.allActions ?? (s.total || 0)}</strong>
          <span className="small muted">Stored in audit_logs</span>
        </div>
      </div>

      <div className="card card-pad stack">
        <div className="row-between">
          <div className="stack-xs">
            <h3>Proxy swaps, break cuts &amp; route timing logs</h3>
            <p className="muted small">Every proxy swap, turnaround break adjustment, and admin route duration change is stored permanently in the database for auditing and analysis.</p>
          </div>
          <Button size="small" variant="secondary" onClick={reload}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </Button>
        </div>

        <div className="row" role="tablist" aria-label="Filter log type">
          <button type="button" className="chip chip-sm" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}>All ({s.allActions ?? items.length})</button>
          <button type="button" className="chip chip-sm" aria-pressed={filter === 'INCIDENT_BUS_SWAPPED'} onClick={() => setFilter('INCIDENT_BUS_SWAPPED')}>Proxy swaps ({s.total || 0})</button>
          <button type="button" className="chip chip-sm" aria-pressed={filter === 'DELAY_BREAK_ABSORBED'} onClick={() => setFilter('DELAY_BREAK_ABSORBED')}>Break cuts ({s.breakCuts || 0})</button>
          {admin && (
            <button type="button" className="chip chip-sm" aria-pressed={filter === 'ROUTE_DURATION_UPDATED'} onClick={() => setFilter('ROUTE_DURATION_UPDATED')}>Route time updates</button>
          )}
        </div>

        {!items.length ? (
          <EmptyState icon={ArrowRightLeft} title="No logged events match this filter">
            When you swap a standby bus, cut a turnaround break, or update a route duration, the full audit record appears here immediately.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>From / original</th>
                  <th>Action / proxy</th>
                  {admin && <th>Operator</th>}
                  <th>Route &amp; time</th>
                  <th>Status</th>
                  <th>Recorded</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const meta = ACTION_META[it.action] || { label: it.action, tone: 'info' };
                  return (
                    <tr key={it.id}>
                      <td><Badge tone={meta.tone}>{meta.label}</Badge></td>
                      <td>
                        <strong>{it.oldBus?.name || '—'}</strong>
                        <div className="small muted">
                          {it.action === 'DELAY_BREAK_ABSORBED' && it.previousDelayMin != null
                            ? `Was ${formatDuration(it.previousDelayMin)} late`
                            : it.action === 'ROUTE_DURATION_UPDATED' && it.previousAvgMin != null
                              ? `Was ${formatDuration(it.previousAvgMin)}`
                              : (it.oldBus?.code || it.oldBus?.regNo || '—')}
                        </div>
                      </td>
                      <td>
                        <span className={it.action === 'INCIDENT_BUS_SWAPPED' ? 'proxy-name-badge' : ''}>
                          <strong>{it.newBus?.name || '—'}</strong>
                        </span>
                        <div className="small muted">
                          {it.action === 'DELAY_BREAK_ABSORBED' && it.remainingDelayMin != null
                            ? `${formatDuration(it.remainingDelayMin)} delay remaining`
                            : it.action === 'ROUTE_DURATION_UPDATED'
                              ? 'Applied 2-way'
                              : (it.newBus?.code || it.newBus?.regNo || '—')}
                        </div>
                      </td>
                      {admin && <td className="small">{it.vendorName}</td>}
                      <td className="small">
                        <strong>{it.route}</strong>
                        <div className="muted">{it.departureAt ? formatDateTime(it.departureAt) : '—'}</div>
                      </td>
                      <td>
                        <Badge tone={it.isActive ? 'warn' : 'ok'}>
                          {it.action === 'INCIDENT_BUS_SWAPPED'
                            ? (it.isActive ? 'Active proxy' : 'Completed')
                            : 'Saved'}
                        </Badge>
                      </td>
                      <td className="small muted">{formatDateTime(it.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
