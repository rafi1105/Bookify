import { ArrowRightLeft, Bus, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from './ui.jsx';
import { useApi } from '../lib/useApi.js';
import { formatDateTime } from '../lib/format.js';

export default function ProxyLogsView({ endpoint, admin = false }) {
  const { loading, error, data, reload } = useApi(endpoint);

  if (loading && !data) return <Skeleton lines={5} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const items = data?.items || [];
  const s = data?.summary || {};

  return (
    <section className="stack">
      <div className="delay-kpi-grid">
        <div className="delay-kpi">
          <span className="small muted"><ArrowRightLeft size={13} aria-hidden="true" /> Total proxy swaps</span>
          <strong>{s.total || 0}</strong>
          <span className="small muted">Single-trip overrides</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><Clock size={13} aria-hidden="true" /> Active right now</span>
          <strong>{s.activeCount || 0}</strong>
          <span className="small muted">Highlighted purple on map</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><Bus size={13} aria-hidden="true" /> Deadhead rescues</span>
          <strong>{s.deadheadCount || 0}</strong>
          <span className="small muted">Repositioned empty buses</span>
        </div>
        <div className="delay-kpi">
          <span className="small muted"><CheckCircle2 size={13} aria-hidden="true" /> Auto-restore rule</span>
          <strong>1 trip</strong>
          <span className="small muted">Original sequence resumes</span>
        </div>
      </div>

      <div className="card card-pad stack">
        <div className="row-between">
          <div className="stack-xs">
            <h3>Proxy &amp; rescue swap history</h3>
            <p className="muted small">Every proxy assignment applies strictly to that single journey (or rescue run). Subsequent trips automatically return to the original bus sequence.</p>
          </div>
          <Button size="small" variant="secondary" onClick={reload}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </Button>
        </div>

        {!items.length ? (
          <EmptyState icon={ArrowRightLeft} title="No proxy swaps recorded yet">
            When you swap a standby bus onto a delayed or incident trip from Alerts, the full proxy record and live map signal appear here.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Original bus</th>
                  <th>Proxy bus</th>
                  {admin && <th>Operator</th>}
                  <th>Route &amp; departure</th>
                  <th>Scope</th>
                  <th>Status</th>
                  <th>Recorded</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td>
                      <strong>{it.oldBus.name}</strong>
                      <div className="small muted">{it.oldBus.code || it.oldBus.regNo || '—'}</div>
                    </td>
                    <td>
                      <span className="proxy-name-badge">
                        <Bus size={13} aria-hidden="true" />
                        <strong>{it.newBus.name}</strong>
                      </span>
                      <div className="small muted">{it.newBus.code || it.newBus.regNo || '—'}</div>
                    </td>
                    {admin && <td className="small">{it.vendorName}</td>}
                    <td className="small">
                      <strong>{it.route}</strong>
                      <div className="muted">{it.departureAt ? formatDateTime(it.departureAt) : '—'}</div>
                    </td>
                    <td className="small">
                      <Badge tone="info">{it.scope === 'ROUND_TRIP' ? 'Round trip' : 'Single trip'}</Badge>
                      <div className="muted">Restores after trip</div>
                    </td>
                    <td>
                      <Badge tone={it.isActive ? 'warn' : 'ok'}>
                        {it.isActive ? 'Active proxy' : 'Completed'}
                      </Badge>
                    </td>
                    <td className="small muted">{formatDateTime(it.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
