import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';
import { Bus, CalendarRange, CheckCircle2, Compass, MessageSquare, Search, Send, Users } from 'lucide-react';
import { Alert, Badge, Button, EmptyState, ErrorState, Field, Skeleton } from '../src/components/ui.jsx';
import { useAuth } from '../src/context/AuthContext.jsx';
import { useToast } from '../src/context/ToastContext.jsx';
import { api } from '../src/lib/api.js';
import { useApi } from '../src/lib/useApi.js';
import { AMENITY_OPTIONS, CHARTER_STATUS, estimateCharterPrice, tripDays } from '../src/lib/charter.js';
import { COACH_LABEL, addDays, dhakaToday, formatBDT, formatDate, formatDateTime } from '../src/lib/format.js';

const POPULAR_DESTINATIONS = ["Cox's Bazar", 'Sylhet', 'Sajek Valley', 'Bandarban', 'Kuakata', 'Sundarbans'];
const TRIP_TYPES = [
  { label: 'Family vacation', note: 'Family vacation trip — flexible sightseeing stops and comfortable rest breaks.' },
  { label: 'Corporate retreat', note: 'Corporate team retreat — punctual pickup and direct highway route.' },
  { label: 'University tour', note: 'Student / university group tour — budget-friendly full coach with music & Wi-Fi.' },
  { label: 'Wedding group', note: 'Wedding guest transport — coordinated pickup and return timing.' },
];

function RequestThread({ id, onChanged }) {
  const { loading, error, data, reload } = useApi(id ? `/api/charters/${id}` : null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState('');

  if (!id) return <EmptyState icon={MessageSquare} title="Select a request">Choose one of your charter requests to view the vendor&apos;s price quote and discuss your trip.</EmptyState>;
  if (loading && !data) return <div className="card card-pad"><Skeleton lines={6} /></div>;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const { request: r, messages } = data;
  const meta = CHARTER_STATUS[r.status] || CHARTER_STATUS.REQUESTED;
  const closed = ['CANCELLED', 'DECLINED'].includes(r.status);
  const days = tripDays(r.startDate, r.endDate);

  async function sendMessage(e) {
    e.preventDefault();
    if (!msg.trim()) return;
    setBusy(true); setActErr('');
    try {
      await api(`/api/charters/${id}`, { method: 'POST', body: { message: msg.trim() } });
      setMsg('');
      reload();
      onChanged();
    } catch (err) {
      setActErr(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function doAction(action) {
    setBusy(true); setActErr('');
    try {
      await api(`/api/charters/${id}`, { method: 'PATCH', body: { action } });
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
          <span className="muted small">{r.vendorName} · {formatDate(`${r.startDate}T12:00:00+06:00`)} to {formatDate(`${r.endDate}T12:00:00+06:00`)} ({days} day{days === 1 ? '' : 's'})</span>
        </div>
        <Badge tone={meta.tone}>{meta.label}</Badge>
      </div>

      <div className="charter-price-grid">
        <div className="charter-price-box">
          <span className="muted small">Estimated total trip price</span>
          <strong>{formatBDT(r.estimatedPrice)}</strong>
        </div>
        <div className={`charter-price-box ${r.quotedPrice ? 'charter-price-quoted' : ''}`}>
          <span className="muted small">Vendor quoted total price</span>
          <strong>{r.quotedPrice ? formatBDT(r.quotedPrice) : 'Waiting for quote'}</strong>
        </div>
      </div>

      <dl className="kv-list">
        <div className="kv"><dt>Passengers</dt><dd>{r.passengerCount}</dd></div>
        <div className="kv"><dt>Coach class</dt><dd>{COACH_LABEL[r.busType] || r.busType}</dd></div>
        {r.busName && <div className="kv"><dt>Assigned bus</dt><dd>{r.busName} ({r.busRegNo || r.busCode})</dd></div>}
        {r.vendorPhone && <div className="kv"><dt>Operator phone</dt><dd>{r.vendorPhone}</dd></div>}
        {r.amenities.length > 0 && <div className="kv"><dt>Requested amenities</dt><dd><span className="row">{r.amenities.map((a) => <Badge key={a}>{a}</Badge>)}</span></dd></div>}
      </dl>

      {actErr && <Alert kind="error">{actErr}</Alert>}

      {r.status === 'QUOTED' && r.quotedPrice && (
        <div className="row charter-actions">
          <Button disabled={busy} onClick={() => doAction('ACCEPT')}><CheckCircle2 size={16} aria-hidden="true" /> Accept {formatBDT(r.quotedPrice)} quote</Button>
          <Button variant="ghost" disabled={busy} onClick={() => doAction('CANCEL')}>Cancel request</Button>
        </div>
      )}
      {r.status === 'REQUESTED' && (
        <div className="row charter-actions">
          <Button variant="ghost" size="small" disabled={busy} onClick={() => doAction('CANCEL')}>Cancel request</Button>
        </div>
      )}
      {r.status === 'ACCEPTED' && (
        <Alert kind="ok">You accepted the total trip price of {formatBDT(r.quotedPrice)}. Continue discussing pickup details or schedule with {r.vendorName} below.</Alert>
      )}

      <div className="stack-s">
        <h3>Discussion with {r.vendorName}</h3>
        <div className="chat-thread" aria-live="polite">
          {!messages.length ? <p className="muted small">No messages yet. Start the discussion to confirm stops, timing, or total price.</p> : messages.map((m) => (
            <div key={m.id} className={`chat-bubble ${m.senderRole === 'PASSENGER' ? 'chat-mine' : 'chat-theirs'}`}>
              <div className="row-between small">
                <strong>{m.senderRole === 'PASSENGER' ? 'You' : m.senderName}</strong>
                <span className="muted">{formatDateTime(m.createdAt)}</span>
              </div>
              <p>{m.message}</p>
              {m.quotedPrice != null && <div className="small strong">Quoted total: {formatBDT(m.quotedPrice)}</div>}
            </div>
          ))}
        </div>
        {!closed && (
          <form className="chat-form" onSubmit={sendMessage}>
            <input className="input" placeholder="Ask about stops, amenities, or negotiate total price…" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} />
            <Button type="submit" disabled={busy || !msg.trim()}><Send size={15} aria-hidden="true" /> Send</Button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function CharterPage() {
  const { query } = useRouter();
  const { session, profile } = useAuth();
  const toast = useToast();
  const options = useApi('/api/charters/options', { auth: false });
  const mine = useApi(session ? '/api/charters' : null);

  const [tab, setTab] = useState('new');
  const [selectedId, setSelectedId] = useState('');
  const [opQuery, setOpQuery] = useState('');
  const [submitErr, setSubmitErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [f, setF] = useState({
    vendorId: '',
    busId: '',
    origin: '',
    destination: '',
    startDate: dhakaToday(2),
    endDate: addDays(dhakaToday(2), 2),
    passengerCount: '30',
    busType: 'AC_ECONOMY',
    amenities: ['Wi-Fi', 'Charging port'],
    contactName: '',
    contactPhone: '',
    notes: '',
  });

  useEffect(() => {
    if (query.tab === 'mine') setTab('mine');
    if (query.from || query.to || query.startDate) {
      setF((p) => ({
        ...p,
        origin: typeof query.from === 'string' ? query.from : p.origin,
        destination: typeof query.to === 'string' ? query.to : p.destination,
        startDate: typeof query.startDate === 'string' ? query.startDate : p.startDate,
        endDate: typeof query.startDate === 'string' ? addDays(query.startDate, 2) : p.endDate,
      }));
    }
  }, [query.tab, query.from, query.to, query.startDate]);

  useEffect(() => {
    if (profile) {
      setF((p) => ({
        ...p,
        contactName: p.contactName || profile.name || '',
        contactPhone: p.contactPhone || profile.phone || '',
      }));
    }
  }, [profile]);

  const operators = useMemo(() => options.data?.operators || [], [options.data]);
  const filteredOperators = useMemo(() => {
    const q = opQuery.trim().toLowerCase();
    if (!q) return operators;
    return operators.filter((op) =>
      op.name.toLowerCase().includes(q) ||
      op.buses.some((b) => `${b.name} ${COACH_LABEL[b.busType]} ${b.amenities.join(' ')}`.toLowerCase().includes(q)));
  }, [operators, opQuery]);
  const selectedOperator = operators.find((o) => o.vendorId === f.vendorId);
  const selectedBus = selectedOperator?.buses.find((b) => b.id === f.busId);

  const estimate = useMemo(() => estimateCharterPrice({
    busType: selectedBus?.busType || f.busType,
    startDate: f.startDate,
    endDate: f.endDate,
    ratePerDay: selectedBus?.dailyRate,
  }), [selectedBus, f.busType, f.startDate, f.endDate]);

  const myRequests = useMemo(() => mine.data?.requests || [], [mine.data]);
  useEffect(() => {
    if (!selectedId && myRequests.length) setSelectedId(myRequests[0].id);
  }, [myRequests, selectedId]);

  function pickBus(op, bus) {
    setF((p) => ({
      ...p,
      vendorId: op.vendorId,
      busId: bus.id,
      busType: bus.busType,
      amenities: bus.amenities?.length ? bus.amenities : p.amenities,
    }));
    setTab('new');
    toast.info(`Selected ${bus.name} from ${op.name}. Fill in your vacation dates below.`);
  }

  async function submitRequest(e) {
    e.preventDefault();
    setBusy(true); setSubmitErr('');
    try {
      const res = await api('/api/charters', {
        method: 'POST',
        body: { ...f, passengerCount: Number(f.passengerCount) },
      });
      toast.success(`Charter request sent! Estimated total: ${formatBDT(res.estimatedPrice)}.`);
      setSelectedId(res.id);
      setTab('mine');
      mine.reload();
    } catch (err) {
      setSubmitErr(err.message);
    } finally {
      setBusy(false);
    }
  }

  const toggleAmenity = (a) => setF((p) => ({
    ...p,
    amenities: p.amenities.includes(a) ? p.amenities.filter((x) => x !== a) : [...p.amenities, a],
  }));

  return (
    <>
      <Head><title>Custom vacation bus charter · Bookify</title></Head>
      <div className="search-bar-band">
        <div className="container stack-s">
          <div className="row-between">
            <div className="stack-xs">
              <h1 className="results-title"><Compass size={24} aria-hidden="true" /> Custom vacation bus charter</h1>
              <p className="muted">Reserve a full bus for family vacations, corporate retreats, or group tours. See estimated total trip prices and discuss directly with the operator.</p>
            </div>
          </div>
          <div className="tabs" role="tablist">
            <button role="tab" className="tab" aria-selected={tab === 'new'} onClick={() => setTab('new')}>Request a bus</button>
            <button role="tab" className="tab" aria-selected={tab === 'mine'} onClick={() => setTab('mine')}>My charter requests{myRequests.length ? ` (${myRequests.length})` : ''}</button>
          </div>
        </div>
      </div>

      <div className="container section-tight stack">
        {tab === 'new' ? (
          <div className="charter-layout">
            <section className="stack">
              <div className="card card-pad stack">
                <h2>Plan your vacation trip</h2>
                {!session && (
                  <Alert kind="info">You can explore operators and estimate total trip prices below. <Link href="/sign-in?next=%2Fcharter">Sign in</Link> to submit a request and chat with the vendor.</Alert>
                )}
                {submitErr && <Alert kind="error">{submitErr}</Alert>}
                <form className="stack" onSubmit={submitRequest}>
                  <div className="form-grid">
                    <Field label="Operator" id="ch-vendor">
                      <select id="ch-vendor" required className="select" value={f.vendorId} onChange={(e) => setF((p) => ({ ...p, vendorId: e.target.value, busId: '' }))}>
                        <option value="">Choose an operator…</option>
                        {operators.map((op) => (
                          <option key={op.vendorId} value={op.vendorId}>{op.name} ({op.busCount} buses · from {formatBDT(op.minDailyRate)}/day)</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Specific bus (optional)" id="ch-bus" hint="Pick a specific coach or let the operator assign a free bus.">
                      <select id="ch-bus" className="select" value={f.busId} disabled={!selectedOperator} onChange={(e) => {
                        const b = selectedOperator?.buses.find((x) => x.id === e.target.value);
                        setF((p) => ({ ...p, busId: e.target.value, busType: b ? b.busType : p.busType }));
                      }}>
                        <option value="">Any matching bus</option>
                        {(selectedOperator?.buses || []).map((b) => (
                          <option key={b.id} value={b.id}>{b.name} · {COACH_LABEL[b.busType]} · {b.capacity} seats · {formatBDT(b.dailyRate)}/day</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Pickup city / location" id="ch-from">
                      <input id="ch-from" required className="input" placeholder="e.g. Dhaka" value={f.origin} onChange={(e) => setF({ ...f, origin: e.target.value })} />
                    </Field>
                    <Field label="Vacation destination" id="ch-to">
                      <input id="ch-to" required className="input" placeholder="e.g. Cox's Bazar, Sylhet, Sajek" value={f.destination} onChange={(e) => setF({ ...f, destination: e.target.value })} />
                      <div className="preset-row" aria-label="Popular vacation destinations">
                        {POPULAR_DESTINATIONS.map((dest) => (
                          <button key={dest} type="button" className="chip chip-sm" aria-pressed={f.destination === dest} onClick={() => setF((p) => ({ ...p, destination: dest }))}>{dest}</button>
                        ))}
                      </div>
                    </Field>
                    <Field label="Start date" id="ch-start">
                      <input id="ch-start" type="date" required min={dhakaToday()} className="input" value={f.startDate} onChange={(e) => setF((p) => ({ ...p, startDate: e.target.value, endDate: p.endDate < e.target.value ? e.target.value : p.endDate }))} />
                    </Field>
                    <Field label="Return date" id="ch-end">
                      <input id="ch-end" type="date" required min={f.startDate} className="input" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
                    </Field>
                    <Field label="Number of passengers" id="ch-pax">
                      <input id="ch-pax" type="number" required min="1" max="120" className="input" value={f.passengerCount} onChange={(e) => setF({ ...f, passengerCount: e.target.value })} />
                    </Field>
                    <Field label="Coach class" id="ch-class">
                      <select id="ch-class" className="select" value={selectedBus?.busType || f.busType} disabled={Boolean(selectedBus)} onChange={(e) => setF({ ...f, busType: e.target.value })}>
                        {Object.entries(COACH_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </Field>
                    <Field label="Your name" id="ch-name">
                      <input id="ch-name" required className="input" value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} />
                    </Field>
                    <Field label="Phone number" id="ch-phone">
                      <input id="ch-phone" required className="input" placeholder="017XXXXXXXX" value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value })} />
                    </Field>
                  </div>

                  <div className="stack-s">
                    <span className="field-label">Preferred amenities</span>
                    <div className="row">
                      {AMENITY_OPTIONS.map((a) => (
                        <button type="button" key={a} className="chip" aria-pressed={f.amenities.includes(a)} onClick={() => toggleAmenity(a)}>{a}</button>
                      ))}
                    </div>
                  </div>

                  <div className="stack-s">
                    <span className="field-label">Trip occasion (optional quick note)</span>
                    <div className="preset-row">
                      {TRIP_TYPES.map((t) => (
                        <button key={t.label} type="button" className="chip chip-sm" aria-pressed={f.notes === t.note} onClick={() => setF((p) => ({ ...p, notes: t.note }))}>{t.label}</button>
                      ))}
                    </div>
                  </div>

                  <Field label="Trip itinerary & special requests" id="ch-notes" hint="Share pickup points, sightseeing stops, or timing preferences to start the discussion.">
                    <textarea id="ch-notes" className="textarea" rows={3} placeholder="e.g. Pickup from Uttara at 6 AM, 2 nights in Cox's Bazar with Inani beach stop…" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
                  </Field>

                  <div className="charter-estimate-bar">
                    <div className="stack-xs">
                      <span className="small muted">Estimated total trip price ({estimate.days} day{estimate.days === 1 ? '' : 's'} × {formatBDT(estimate.dailyRate)}/day)</span>
                      <strong className="fare">{formatBDT(estimate.totalPrice)}</strong>
                      <span className="small muted">Final price is confirmed after you discuss your exact itinerary with the operator.</span>
                    </div>
                    {session ? (
                      <Button type="submit" disabled={busy || !f.vendorId}>{busy ? 'Sending…' : 'Send vacation request'}</Button>
                    ) : (
                      <Link href="/sign-in?next=%2Fcharter" className="btn btn-primary">Sign in to request</Link>
                    )}
                  </div>
                </form>
              </div>
            </section>

            <aside className="stack">
              <div className="row-between">
                <h2>Available operators &amp; buses</h2>
                <span className="muted small">{filteredOperators.length} operator{filteredOperators.length === 1 ? '' : 's'}</span>
              </div>
              <div className="search-box charter-op-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" className="table-search-input" placeholder="Search operator, coach, or amenity…" aria-label="Search operators and buses" value={opQuery} onChange={(e) => setOpQuery(e.target.value)} />
              </div>
              {options.loading ? <Skeleton lines={6} /> : options.error ? <ErrorState error={options.error} onRetry={options.reload} /> : !filteredOperators.length ? (
                <EmptyState icon={Bus} title={opQuery ? 'No matching operators' : 'No operators available yet'} />
              ) : (
                <div className="stack">
                  {filteredOperators.map((op) => (
                    <div key={op.vendorId} className="card card-pad stack-s">
                      <div className="row-between">
                        <strong>{op.name}</strong>
                        <Badge tone="brand">From {formatBDT(op.minDailyRate)}/day</Badge>
                      </div>
                      <div className="stack-s">
                        {op.buses.slice(0, 4).map((b) => (
                          <div key={b.id} className="charter-bus-row">
                            <div className="stack-xs">
                              <div className="row">
                                <strong>{b.name}</strong>
                                <Badge tone={b.charterEnabled ? 'ok' : 'info'}>{COACH_LABEL[b.busType]}</Badge>
                                {b.charterEnabled && <Badge tone="warn">Charter ready</Badge>}
                              </div>
                              <span className="small muted"><Users size={13} aria-hidden="true" /> {b.capacity} seats · {formatBDT(b.dailyRate)}/day</span>
                              {b.amenities.length > 0 && (
                                <div className="amenity-pills">
                                  {b.amenities.slice(0, 5).map((a) => <span key={a} className="amenity-pill">{a}</span>)}
                                </div>
                              )}
                            </div>
                            <Button size="small" variant={f.busId === b.id ? 'primary' : 'secondary'} onClick={() => pickBus(op, b)}>
                              {f.busId === b.id ? 'Selected' : 'Select'}
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </aside>
          </div>
        ) : !session ? (
          <EmptyState icon={MessageSquare} title="Sign in to view your charter requests">
            <Link href="/sign-in?next=%2Fcharter%3Ftab%3Dmine" className="btn btn-primary">Sign in</Link>
          </EmptyState>
        ) : mine.loading && !mine.data ? (
          <Skeleton lines={6} />
        ) : mine.error ? (
          <ErrorState error={mine.error} onRetry={mine.reload} />
        ) : !myRequests.length ? (
          <EmptyState icon={CalendarRange} title="No charter requests yet">
            <Button onClick={() => setTab('new')}>Request your first vacation bus</Button>
          </EmptyState>
        ) : (
          <div className="charter-split">
            <div className="stack-s">
              {myRequests.map((r) => {
                const meta = CHARTER_STATUS[r.status] || CHARTER_STATUS.REQUESTED;
                return (
                  <button key={r.id} type="button" className={`card card-pad charter-req-item ${selectedId === r.id ? 'is-selected' : ''}`} onClick={() => setSelectedId(r.id)}>
                    <div className="row-between">
                      <strong>{r.origin} → {r.destination}</strong>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <div className="small muted">{r.vendorName} · {r.startDate} to {r.endDate} · {r.passengerCount} pax</div>
                    <div className="row-between small">
                      <span className="muted">Est. {formatBDT(r.estimatedPrice)}</span>
                      {r.quotedPrice && <strong className="saving-text">Quoted {formatBDT(r.quotedPrice)}</strong>}
                    </div>
                  </button>
                );
              })}
            </div>
            <RequestThread id={selectedId} onChanged={mine.reload} />
          </div>
        )}
      </div>
    </>
  );
}
