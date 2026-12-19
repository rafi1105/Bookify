import { useState } from 'react';
import { Bell, Bus } from 'lucide-react';
import OperatorShell from '../../src/components/OperatorShell.jsx';
import IncidentBoard from '../../src/components/IncidentAlerts.jsx';
import DelayedTripsPanel from '../../src/components/DelayedTripsPanel.jsx';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../../src/components/ui.jsx';
import { api } from '../../src/lib/api.js';
import { formatDateTime, formatDuration } from '../../src/lib/format.js';
import { useApi } from '../../src/lib/useApi.js';
import { useLive } from '../../src/lib/useLive.js';

export default function Alerts() {
  const [tab, setTab] = useState('incidents');
  const incidents = useLive('/api/operator/incidents', { interval: 15000 });
  const { loading, error, data, reload } = useApi('/api/operator/notifications');
  const read = async (id) => { await api('/api/operator/notifications', { method: 'PATCH', body: id ? { id } : {} }); reload(); };

  const activeCount = incidents.data?.incidents?.length || 0;
  const unreadDelays = data?.unread || 0;

  return (
    <OperatorShell
      title="Alerts"
      subtitle="Active accidents, breakdowns, heavy traffic and late trips — with standby buses ready to take over."
      actions={tab === 'history' && unreadDelays ? <Button variant="secondary" onClick={() => read()}>Mark all read</Button> : null}
    >
      <div className="tabs" role="tablist" aria-label="Alert categories">
        <button role="tab" className="tab" aria-selected={tab === 'incidents'} onClick={() => setTab('incidents')}>
          Active incidents{activeCount ? ` (${activeCount})` : ''}
        </button>
        <button role="tab" className="tab" aria-selected={tab === 'delayed'} onClick={() => setTab('delayed')}>
          Late &amp; delayed buses
        </button>
        <button role="tab" className="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>
          Delay history{unreadDelays ? ` (${unreadDelays})` : ''}
        </button>
      </div>

      {tab === 'incidents' && (
        <IncidentBoard endpoint="/api/operator/incidents" busPatchUrl={(id) => `/api/operator/buses/${id}`} />
      )}

      {tab === 'delayed' && (
        <DelayedTripsPanel showAlertsLink={false} />
      )}

      {tab === 'history' && (
        <section className="stack-s">
          {loading && !data ? <Skeleton lines={3} /> : error ? <ErrorState error={error} onRetry={reload} /> : !data.notifications.length ? (
            <EmptyState icon={Bell} title="No delay notifications" />
          ) : (
            <div className="stack">
              {data.notifications.map((n) => (
                <article key={n.id} className="card card-pad stack-s alert-card">
                  <div className="row-between alert-card-head">
                    <div className="row">
                      <h3>{n.title}</h3>
                      {n.resolved_at
                        ? <Badge tone="ok">Back on time</Badge>
                        : <Badge tone="warn">+{formatDuration(n.payload.delay_min)} late</Badge>}
                      {!n.read_at && !n.resolved_at && <Badge tone="brand">New</Badge>}
                    </div>
                    {!n.read_at && !n.resolved_at && (
                      <Button size="small" variant="secondary" onClick={() => read(n.id)}>Mark read</Button>
                    )}
                  </div>
                  <p>{n.body}</p>
                  <p className="muted small">Departure {n.trips ? formatDateTime(n.trips.departure_at) : ''} · updated {formatDateTime(n.updated_at)}</p>
                  {!n.resolved_at && n.payload.replacements?.length > 0 && (
                    <div className="alert-replacements" aria-label="Free buses that could run this trip">
                      <span className="small muted">Suggested free standby buses</span>
                      <div className="alert-replacement-list">
                        {n.payload.replacements.map((r) => (
                          <span key={r.bus_id} className="alert-replacement-pill">
                            <Bus size={13} aria-hidden="true" />
                            <strong>{r.name}</strong>
                            <span className="muted">· {r.reg_no}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </OperatorShell>
  );
}
