import { useState } from 'react';
import { Tag } from 'lucide-react';
import AdminShell from '../../src/components/AdminShell.jsx';
import DataTable from '../../src/components/DataTable.jsx';
import { Badge, Button, EmptyState, ErrorState, Field, Modal, Skeleton } from '../../src/components/ui.jsx';
import { api } from '../../src/lib/api.js';
import { formatBDT, formatDate } from '../../src/lib/format.js';
import { useApi } from '../../src/lib/useApi.js';

function NewCoupon({ onDone, onClose }) {
  const [f, setF] = useState({ code: '', isPercentage: true, value: '', expiresAt: '', maxUses: '', perUserLimit: '1', minAmount: '', maxDiscount: '', description: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api('/api/admin/coupons', { method: 'POST', body: { ...f, value: Number(f.value), expiresAt: f.expiresAt ? `${f.expiresAt}T23:59:59+06:00` : '' } });
      onDone();
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="New coupon" size="md" onClose={onClose} onSubmit={save} submitLabel="Create coupon" busy={busy} error={error}>
      <div className="form-grid">
        <Field label="Code" id="c-code"><input id="c-code" required className="input" value={f.code} onChange={set('code')} maxLength={30} /></Field>
        <Field label="Type" id="c-type"><select id="c-type" className="select" value={f.isPercentage ? 'pct' : 'flat'} onChange={(e) => setF({ ...f, isPercentage: e.target.value === 'pct' })}><option value="pct">Percentage off</option><option value="flat">Fixed amount off (BDT)</option></select></Field>
        <Field label={f.isPercentage ? 'Percent off' : 'Amount off (BDT)'} id="c-val"><input id="c-val" type="number" required min="1" max={f.isPercentage ? 100 : 20000} className="input" value={f.value} onChange={set('value')} /></Field>
        <Field label="Valid until" id="c-exp"><input id="c-exp" type="date" required className="input" value={f.expiresAt} onChange={set('expiresAt')} /></Field>
        <Field label="Total uses (blank = unlimited)" id="c-max"><input id="c-max" type="number" min="1" className="input" value={f.maxUses} onChange={set('maxUses')} /></Field>
        <Field label="Uses per person" id="c-per"><input id="c-per" type="number" min="1" className="input" value={f.perUserLimit} onChange={set('perUserLimit')} /></Field>
        <Field label="Minimum booking (BDT)" id="c-min"><input id="c-min" type="number" min="0" className="input" value={f.minAmount} onChange={set('minAmount')} /></Field>
        {f.isPercentage && <Field label="Largest discount (BDT)" id="c-cap"><input id="c-cap" type="number" min="1" className="input" value={f.maxDiscount} onChange={set('maxDiscount')} /></Field>}
      </div>
    </Modal>
  );
}

export default function Coupons() {
  const { loading, error, data, reload } = useApi('/api/admin/coupons');
  const [open, setOpen] = useState(false);
  const toggle = async (c) => { await api('/api/admin/coupons', { method: 'PATCH', body: { id: c.id, status: c.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } }); reload(); };
  const columns = [
    { key: 'code', label: 'Code', sort: (c) => c.code, render: (c) => <strong>{c.code}</strong> },
    { key: 'value', label: 'Discount', sort: (c) => c.discount_value, render: (c) => c.is_percentage ? `${Number(c.discount_value)}%${c.max_discount ? ` (up to ${formatBDT(c.max_discount)})` : ''}` : formatBDT(c.discount_value) },
    { key: 'limits', label: 'Limits', render: (c) => <>{c.max_uses ? `${c.max_uses} uses` : 'Unlimited'} · {c.per_user_limit} per person{Number(c.min_amount) > 0 ? ` · min ${formatBDT(c.min_amount)}` : ''}</> },
    { key: 'exp', label: 'Valid until', sort: (c) => c.expiration_date, render: (c) => formatDate(c.expiration_date) },
    { key: 'status', label: 'Status', render: (c) => <Badge tone={c.status === 'ACTIVE' ? 'ok' : 'warn'}>{c.status}</Badge> },
    { key: 'actions', label: '', align: 'right', render: (c) => <Button size="small" variant="ghost" onClick={() => toggle(c)}>{c.status === 'ACTIVE' ? 'Turn off' : 'Turn on'}</Button> },
  ];
  return (
    <AdminShell title="Coupons" subtitle="Discount codes passengers can apply at checkout." actions={<Button onClick={() => setOpen(true)}>New coupon</Button>}>
      {loading && !data ? <Skeleton lines={4} /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataTable rows={data.coupons} columns={columns} initialSort={{ key: 'code', dir: 'asc' }} empty={<EmptyState icon={Tag} title="No coupons yet" />} />
      )}
      {open && <NewCoupon onClose={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />}
    </AdminShell>
  );
}
