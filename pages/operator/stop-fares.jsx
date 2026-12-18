import { useState } from 'react';
import { Route as RouteIcon } from 'lucide-react';
import OperatorShell from '../../src/components/OperatorShell.jsx';
import DataTable from '../../src/components/DataTable.jsx';
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Modal, Skeleton } from '../../src/components/ui.jsx';
import { api } from '../../src/lib/api.js';
import { COACH_LABEL, formatBDT } from '../../src/lib/format.js';
import { useApi } from '../../src/lib/useApi.js';

function Propose({ permissions, onDone, onClose }) {
  const [f, setF] = useState({ permissionId: '', stop: '', fare: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const perm = permissions.find((p) => p.id === f.permissionId);
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await api('/api/operator/stop-fares', { method: 'POST', body: { ...f, fare: Number(f.fare) } }); onDone(); } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="Propose a stop fare" subtitle="The fare for a passenger riding from the start of the route to this stop." size="sm" onClose={onClose} onSubmit={save} submitLabel="Send to admin" busy={busy} error={error}>
      <div className="stack">
        <Field label="Route" id="p-route"><select id="p-route" required className="select" value={f.permissionId} onChange={(e) => setF({ permissionId: e.target.value, stop: '', fare: '' })}>
          <option value="">Select…</option>{permissions.map((p) => <option key={p.id} value={p.id}>{p.origin} → {p.destination} · {COACH_LABEL[p.bus_type]}</option>)}</select></Field>
        <Field label="Stop" id="p-stop"><select id="p-stop" required className="select" value={f.stop} onChange={(e) => setF({ ...f, stop: e.target.value })}>
          <option value="">Select…</option>{(perm?.stops || []).map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
        <Field label="Fare to this stop (BDT)" id="p-fare" hint={perm ? `Up to the route fare of ${formatBDT(perm.approved_fare)}` : undefined}>
          <input id="p-fare" type="number" required min="1" step="0.01" className="input" value={f.fare} onChange={(e) => setF({ ...f, fare: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export default function StopFares() {
  const { loading, error, data, reload } = useApi('/api/operator/stop-fares');
  const [open, setOpen] = useState(false);
  const columns = [
    { key: 'route', label: 'Route', sort: (p) => p.stop_name, render: (p) => <>{p.route_permissions.origin} → {p.route_permissions.destination}<div className="muted small">Stop: {p.stop_name}</div></> },
    { key: 'fare', label: 'Fare to stop', sort: (p) => p.proposed_fare, render: (p) => formatBDT(p.proposed_fare) },
    { key: 'status', label: 'Status', render: (p) => <Badge tone={p.status === 'APPROVED' ? 'ok' : p.status === 'REJECTED' ? 'danger' : 'warn'}>{p.status}</Badge> },
    { key: 'note', label: 'Admin note', render: (p) => p.admin_note || '—' },
  ];
  return (
    <OperatorShell title="Stop fares" subtitle="Fares to each stop follow the distance. Propose a different fare for a stop; the admin must approve it first."
      actions={<Button onClick={() => setOpen(true)}>Propose a fare</Button>}>
      {loading ? <Skeleton lines={4} /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <>
          {!data.permissions.length && <Alert kind="warn">You need an approved route before you can propose stop fares.</Alert>}
          <DataTable rows={data.proposals} columns={columns} initialSort={{ key: 'route', dir: 'asc' }} empty={<EmptyState icon={RouteIcon} title="No proposals yet" />} />
          {open && <Propose permissions={data.permissions} onClose={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />}
        </>
      )}
    </OperatorShell>
  );
}
