import { useState } from 'react';
import { Route as RouteIcon } from 'lucide-react';
import AdminShell from '../../src/components/AdminShell.jsx';
import DataTable from '../../src/components/DataTable.jsx';
import PromptModal from '../../src/components/PromptModal.jsx';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../../src/components/ui.jsx';
import { api } from '../../src/lib/api.js';
import { COACH_LABEL, formatBDT } from '../../src/lib/format.js';
import { useApi } from '../../src/lib/useApi.js';

const TABS = ['PENDING', 'APPROVED', 'REJECTED'];

export default function StopFares() {
  const [status, setStatus] = useState('PENDING');
  const { loading, error, data, reload } = useApi(`/api/admin/stop-fares?status=${status}`);
  const [reject, setReject] = useState(null);
  const act = async (id, body) => { await api(`/api/admin/stop-fares/${id}`, { method: 'PATCH', body }); setReject(null); reload(); };
  const columns = [
    { key: 'operator', label: 'Operator', sort: (p) => p.vendors.company_name, render: (p) => <strong>{p.vendors.company_name}</strong> },
    { key: 'route', label: 'Route and stop', sort: (p) => p.stop_name, render: (p) => <>{p.route_permissions.origin} → {p.route_permissions.destination} · {COACH_LABEL[p.route_permissions.bus_type]}<div className="muted small">Stop: {p.stop_name}</div></> },
    { key: 'fare', label: 'Proposed fare to stop', sort: (p) => p.proposed_fare, render: (p) => <>{formatBDT(p.proposed_fare)}<div className="muted small">Route fare {formatBDT(p.route_permissions.approved_fare)}</div></> },
    { key: 'status', label: 'Status', render: (p) => <Badge tone={p.status === 'APPROVED' ? 'ok' : p.status === 'REJECTED' ? 'danger' : 'warn'}>{p.status}</Badge> },
    { key: 'actions', label: '', align: 'right', className: 'nowrap', render: (p) => p.status === 'PENDING' ? (
      <><Button size="small" onClick={() => act(p.id, { action: 'approve' })}>Approve</Button><Button size="small" variant="ghost" onClick={() => setReject(p)}>Reject</Button></>
    ) : (p.admin_note || '') },
  ];
  return (
    <AdminShell title="Stop fares" subtitle="Fares to a stop are worked out by distance. Operators can propose a different fare; it only applies after you approve it.">
      <div className="tabs" role="tablist">{TABS.map((s) => <button key={s} role="tab" className="tab" aria-selected={status === s} onClick={() => setStatus(s)}>{s[0] + s.slice(1).toLowerCase()}</button>)}</div>
      {loading ? <Skeleton lines={4} /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataTable key={status} rows={data.proposals} columns={columns} initialSort={{ key: 'operator', dir: 'asc' }} searchPlaceholder="Search operator or stop"
          searchText={(p) => `${p.vendors.company_name} ${p.stop_name}`} empty={<EmptyState icon={RouteIcon} title={`No ${status.toLowerCase()} proposals`} />} />
      )}
      {reject && <PromptModal title="Reject proposal" label="Note for the operator" type="textarea" min={5} confirm="Reject" tone="danger" onClose={() => setReject(null)} onSubmit={(v) => act(reject.id, { action: 'reject', note: v })} />}
    </AdminShell>
  );
}
