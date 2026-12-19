import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import OperatorShell from '../../src/components/OperatorShell.jsx';
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Skeleton } from '../../src/components/ui.jsx';
import { useToast } from '../../src/context/ToastContext.jsx';
import { api } from '../../src/lib/api.js';
import { useApi } from '../../src/lib/useApi.js';
import { CHARTER_STATUS, tripDays } from '../../src/lib/charter.js';
import { COACH_LABEL, formatBDT, formatDate, formatDateTime } from '../../src/lib/format.js';

function OperatorCharterDetail({ id, onChanged }) {
  const toast = useToast();
  const { loading, error, data, reload } = useApi(id ? `/api/operator/charters/${id}` : null);
  const [quote, setQuote] = useState('');
  const [busId, setBusId] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState('');

  useEffect(() => {
    if (data?.request) {
      setQuote(String(data.request.quotedPrice || data.request.estimatedPrice || ''));
      setBusId(data.request.busId || '');
    }
  }, [data?.request]);

  if (!id) return <EmptyState icon={MessageSquare} title="Select a charter request">Pick a passenger vacation trip request on the left to quote a total trip price, assign a bus, and discuss details.</EmptyState>;
  if (loading && !data) return <div className="card card-pad"><Skeleton lines={6} /></div>;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const { request: r, messages, buses } = data;
  const meta = CHARTER_STATUS[r.status] || CHARTER_STATUS.REQUESTED;
  const closed = ['CANCELLED', 'DECLINED'].includes(r.status);
  const days = tripDays(r.startDate, r.endDate);

  async function sendQuote(e) {
    e.preventDefault();
    setBusy(true); setActErr('');
    try {
      await api(`/api/operator/charters/${id}`, {
        method: 'PATCH',
        body: { action: 'QUOTE', quotedPrice: Number(quote), busId: busId || undefined, message: quoteNote.trim() || undefined },
      });
      setQuoteNote('');
      toast.success('Total trip price quote sent to the passenger.');
      reload();
      onChanged();
    } catch (err) {
      setActErr(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    setBusy(true); setActErr('');
    try {
      await api(`/api/operator/charters/${id}`, { method: 'PATCH', body: { action: 'DECLINE', message: quoteNote.trim() || undefined } });
      toast.info('Charter request declined.');
      reload();
      onChanged();
    } catch (err) {
      setActErr(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage(e) {
    e.preventDefault();
    if (!msg.trim()) return;
    setBusy(true); setActErr('');
    try {
      await api(`/api/operator/charters/${id}`, { method: 'POST', body: { message: msg.trim() } });
      setMsg('');
      reload();
      onChanged();
    } catch (err) {
      setActErr(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card-pad stack">
      <div className="row-between">
        <div className="stack-xs">
          <h2>{r.origin} → {r.destination}</h2>
          <span className="muted small">{formatDate(`${r.startDate}T12:00:00+06:00`)} to {formatDate(`${r.endDate}T12:00:00+06:00`)} ({days} day{days === 1 ? '' : 's'})</span>
        </div>
        <Badge tone={meta.tone}>{meta.label}</Badge>
      </div>

      <dl className="kv-list">
        <div className="kv"><dt>Passenger contact</dt><dd><strong>{r.contactName}</strong> · {r.contactPhone}</dd></div>
        <div className="kv"><dt>Group size</dt><dd>{r.passengerCount} passengers</dd></div>
        <div className="kv"><dt>Requested class</dt><dd>{COACH_LABEL[r.busType] || r.busType}</dd></div>
        <div className="kv"><dt>Estimated total</dt><dd>{formatBDT(r.estimatedPrice)}</dd></div>
        <div className="kv"><dt>Your quoted total</dt><dd><strong>{r.quotedPrice ? formatBDT(r.quotedPrice) : 'Not quoted yet'}</strong></dd></div>
        {r.busName && <div className="kv"><dt>Assigned bus</dt><dd>{r.busName} ({r.busRegNo || r.busCode})</dd></div>}
        {r.amenities.length > 0 && <div className="kv"><dt>Requested amenities</dt><dd><span className="row">{r.amenities.map((a) => <Badge key={a}>{a}</Badge>)}</span></dd></div>}
      </dl>

      {actErr && <Alert kind="error">{actErr}</Alert>}

      {!closed && (
        <form className="card card-pad stack-s quote-panel" onSubmit={sendQuote}>
          <h3>Quote total trip price &amp; assign bus</h3>
          <div className="form-grid">
            <Field label="Total trip price (BDT)" id="q-price">
              <input id="q-price" type="number" required min="1000" max="5000000" className="input" value={quote} onChange={(e) => setQuote(e.target.value)} />
            </Field>
            <Field label="Assign bus from your fleet" id="q-bus">
              <select id="q-bus" className="select" value={busId} onChange={(e) => setBusId(e.target.value)}>
                <option value="">Choose later…</option>
                {buses.map((b) => (
                  <option key={b.id} value={b.id}>{b.name} · {COACH_LABEL[b.busType]} · {b.capacity} seats ({b.regNo})</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Message with quote (optional)" id="q-note">
            <input id="q-note" className="input" placeholder="e.g. Includes fuel, highway tolls and driver allowance." value={quoteNote} onChange={(e) => setQuoteNote(e.target.value)} maxLength={500} />
          </Field>
          <div className="row">
            <Button type="submit" disabled={busy}>{r.quotedPrice ? 'Update quote' : 'Send quote'}</Button>
            {r.status !== 'ACCEPTED' && <Button type="button" variant="ghost" disabled={busy} onClick={decline}>Decline request</Button>}
          </div>
        </form>
      )}

      <div className="stack-s">
        <h3>Discussion with {r.contactName}</h3>
        <div className="chat-thread" aria-live="polite">
          {!messages.length ? <p className="muted small">No messages yet.</p> : messages.map((m) => (
            <div key={m.id} className={`chat-bubble ${m.senderRole === 'OPERATOR' ? 'chat-mine' : 'chat-theirs'}`}>
              <div className="row-between small">
                <strong>{m.senderRole === 'OPERATOR' ? 'You (Operator)' : m.senderName}</strong>
                <span className="muted">{formatDateTime(m.createdAt)}</span>
              </div>
              <p>{m.message}</p>
              {m.quotedPrice != null && <div className="small strong">Quoted total: {formatBDT(m.quotedPrice)}</div>}
            </div>
          ))}
        </div>
        {!closed && (
          <form className="chat-form" onSubmit={sendMessage}>
            <input className="input" placeholder="Reply to passenger about itinerary, timing or pricing…" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} />
            <Button type="submit" disabled={busy || !msg.trim()}><Send size={15} aria-hidden="true" /> Send</Button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function OperatorCharters() {
  const { loading, error, data, reload } = useApi('/api/operator/charters');
  const [selectedId, setSelectedId] = useState('');
  const list = useMemo(() => data?.requests || [], [data]);

  useEffect(() => {
    if (!selectedId && list.length) setSelectedId(list[0].id);
  }, [list, selectedId]);

  return (
    <OperatorShell title="Charter requests" subtitle="Custom vacation and group bus requests from passengers. Quote total trip prices, assign a bus and discuss details.">
      {loading && !data ? <Skeleton lines={6} /> : error ? <ErrorState error={error} onRetry={reload} /> : !list.length ? (
        <EmptyState icon={MessageSquare} title="No charter requests yet">
          When passengers request one of your buses for a custom vacation trip, it will appear here. Enable charter availability on your buses under Buses → Bus details → Edit details.
        </EmptyState>
      ) : (
        <div className="charter-split">
          <div className="stack-s">
            {list.map((r) => {
              const meta = CHARTER_STATUS[r.status] || CHARTER_STATUS.REQUESTED;
              return (
                <button key={r.id} type="button" className={`card card-pad charter-req-item ${selectedId === r.id ? 'is-selected' : ''}`} onClick={() => setSelectedId(r.id)}>
                  <div className="row-between">
                    <strong>{r.origin} → {r.destination}</strong>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  <div className="small muted">{r.contactName} · {r.startDate} to {r.endDate} · {r.passengerCount} pax</div>
                  <div className="row-between small">
                    <span className="muted">Est. {formatBDT(r.estimatedPrice)}</span>
                    {r.quotedPrice && <strong className="saving-text">Quoted {formatBDT(r.quotedPrice)}</strong>}
                  </div>
                </button>
              );
            })}
          </div>
          <OperatorCharterDetail id={selectedId} onChanged={reload} />
        </div>
      )}
    </OperatorShell>
  );
}
