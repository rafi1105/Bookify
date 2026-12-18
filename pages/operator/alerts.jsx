import { Bell, Bus } from 'lucide-react';
import OperatorShell from '../../src/components/OperatorShell.jsx';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../../src/components/ui.jsx';
import { api } from '../../src/lib/api.js';
import { formatDateTime } from '../../src/lib/format.js';
import { useApi } from '../../src/lib/useApi.js';

export default function Alerts() {
  const { loading, error, data, reload } = useApi('/api/operator/notifications');
  const read = async (id) => { await api('/api/operator/notifications', { method: 'PATCH', body: id ? { id } : {} }); reload(); };
  return (
    <OperatorShell title="Alerts" subtitle="We tell you when one of your trips is running late, and which free buses could run it instead."
      actions={data?.unread ? <Button variant="secondary" onClick={() => read()}>Mark all read</Button> : null}>
      {loading && !data ? <Skeleton lines={4} /> : error ? <ErrorState error={error} onRetry={reload} /> : !data.notifications.length ? (
        <EmptyState icon={Bell} title="No alerts" />
      ) : (
        <div className="stack">
          {data.notifications.map((n) => (
            <article key={n.id} className="card stack-s alert-card">
              <div className="row">
                <h3>{n.title}</h3>
                {n.resolved_at ? <Badge tone="ok">Back on time</Badge> : <Badge tone="warn">Late {n.payload.delay_min} min</Badge>}
                {!n.read_at && !n.resolved_at && <Badge tone="brand">New</Badge>}
              </div>
              <p>{n.body}</p>
              <p className="muted small">Departure {n.trips ? formatDateTime(n.trips.departure_at) : ''} · updated {formatDateTime(n.updated_at)}</p>
              {!n.resolved_at && n.payload.replacements?.length > 0 && (
                <ul className="assigned-list" aria-label="Free buses that could run this trip">
                  {n.payload.replacements.map((r) => <li key={r.bus_id} className="row small"><Bus size={14} aria-hidden="true" /> <strong>{r.name}</strong> · {r.reg_no} is free for this trip</li>)}
                </ul>
              )}
              {!n.read_at && !n.resolved_at && <div><Button size="small" variant="ghost" onClick={() => read(n.id)}>Mark read</Button></div>}
            </article>
          ))}
        </div>
      )}
    </OperatorShell>
  );
}
