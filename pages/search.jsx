import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useMemo, useState } from 'react';
import { ArrowRight, Armchair, Bus, Clock, MapPin, Sparkles, Star, Tag } from 'lucide-react';
import SearchForm from '../src/components/SearchForm.jsx';
import RouteMap from '../src/components/map/RouteMap.jsx';
import MapStopFinder from '../src/components/map/MapStopFinder.jsx';
import { Badge, EmptyState, ErrorState, Skeleton } from '../src/components/ui.jsx';
import { useApi } from '../src/lib/useApi.js';
import { compareRecommended } from '../src/lib/fare.js';
import { COACH_LABEL, addDays, dhakaDateFromMs, dhakaHour, dhakaToday, formatBDT, formatDate, formatDuration, formatTime } from '../src/lib/format.js';
import { simNowMs, useSim } from '../src/lib/sim.js';

const WINDOWS = [
  { id: 'night', label: 'Before 6 AM', test: (h) => h < 6 },
  { id: 'morning', label: '6 AM – 12 PM', test: (h) => h >= 6 && h < 12 },
  { id: 'afternoon', label: '12 – 6 PM', test: (h) => h >= 12 && h < 18 },
  { id: 'evening', label: 'After 6 PM', test: (h) => h >= 18 },
];

function toggle(set, value) {
  const next = new Set(set);
  if (next.has(value)) next.delete(value); else next.add(value);
  return next;
}

function DateStrip({ from, to, date }) {
  const { ready: simReady } = useSim();
  const today = simReady ? dhakaDateFromMs(simNowMs()) : dhakaToday();
  const start = addDays(date, -3) < today ? today : addDays(date, -3);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <nav className="date-strip" aria-label="Choose another date">
      {days.map((d) => (
        <Link key={d} href={{ pathname: '/search', query: { from, to, date: d } }} className="date-chip" aria-current={d === date ? 'date' : undefined}>
          <span className="small">{formatDate(d + 'T12:00:00+06:00', { weekday: 'short' })}</span>
          <strong>{formatDate(d + 'T12:00:00+06:00', { day: 'numeric', month: 'short' })}</strong>
        </Link>
      ))}
    </nav>
  );
}

function TripCard({ trip }) {
  const soldOut = trip.available_seats <= 0;
  const low = !soldOut && trip.available_seats <= 5;
  return (
    <article className="card trip-card">
      <div className="trip-main">
        <div className="trip-id">
          {trip.image_url && <img className="trip-thumb" src={trip.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <div className="stack-s">
            <div className="row">
              <h3>{trip.operator_name}</h3>
              <Badge tone="brand">{COACH_LABEL[trip.bus_type] || trip.bus_type}</Badge>
              {trip.seat_kind === 'BERTH' && <Badge tone="info">Berth</Badge>}
              {trip.via && <Badge tone="info">Via {trip.destination}</Badge>}
              {trip.has_offer && <Badge tone="warn"><Tag size={12} aria-hidden="true" /> {trip.offer_pct}% off</Badge>}
              {trip.badges?.includes('most_amenities') && <Badge tone="ok"><Sparkles size={12} aria-hidden="true" /> Most amenities</Badge>}
              {trip.badges?.includes('best_traffic') && <Badge tone="info"><Clock size={12} aria-hidden="true" /> Least traffic</Badge>}
              {trip.badges?.includes('cheapest') && <Badge tone="ok">Cheapest</Badge>}
              {trip.badges?.includes('fastest') && <Badge tone="ok">Fastest</Badge>}
            </div>
            <p className="muted small">{trip.bus_name} · {trip.bus_code}</p>
            {trip.amenities?.length > 0 && (
              <div className="amenity-pills" aria-label="Amenities">
                {trip.amenities.map((a) => <span key={a} className="amenity-pill">{a}</span>)}
              </div>
            )}
            <p className="small row">
              <Star size={14} aria-hidden="true" /> {trip.rating_count ? `${trip.rating} (${trip.rating_count} reviews)` : 'New on Bookify'}
            </p>
          </div>
        </div>
        <div className="trip-times">
          <div><strong className="time">{formatTime(trip.departure_at)}</strong><div className="muted small">{trip.via ? trip.board_at : trip.origin}</div></div>
          <div className="trip-line">
            <span className="small muted">{formatDuration(trip.duration_min)}{trip.via ? ' leg' : ''}</span>
            {trip.traffic && (
              <span className={`traffic-pill traffic-pill-${trip.traffic.level}`}>
                {trip.traffic.level === 'clear' ? 'Smooth road' : trip.traffic.level === 'heavy' ? `Heavy traffic (~+${trip.traffic.delayMin}m)` : `Slow traffic (~+${trip.traffic.delayMin}m)`}
              </span>
            )}
            {trip.delay_min > 0 && <span className="small delay-text">Delayed {formatDuration(trip.delay_min)} · was {formatTime(trip.scheduled_departure_at)}</span>}
          </div>
          <div><strong className="time">{formatTime(trip.arrival_at)}</strong><div className="muted small">{trip.destination}{trip.via ? ' (final)' : ''}</div></div>
        </div>
        <div className="trip-buy">
          <div className="fare">
            {trip.has_offer && trip.regular_fare && <span className="fare-was muted small">{formatBDT(Math.round(Number(trip.regular_fare)))}</span>}
            {formatBDT(Math.round(Number(trip.fare)))}<span className="muted small"> / seat</span>
          </div>
          {trip.has_offer && trip.offer_saving > 0 && <div className="small saving-text">Offer: save {formatBDT(Math.round(Number(trip.offer_saving)))} per seat</div>}
          {trip.via && (
            <div className="muted small">
              {trip.board_at} → {trip.drop_at}{trip.segment_km ? ` · ~${trip.segment_km} km` : ''}
              {trip.full_fare && Number(trip.full_fare) > Number(trip.fare) && (
                <div className="small saving-text">
                  Full route {formatBDT(Math.round(Number(trip.full_fare)))} · Save {formatBDT(Math.round(Number(trip.full_fare) - Number(trip.fare)))} (km-based fare)
                </div>
              )}
            </div>
          )}
          {!trip.has_offer && trip.saving > 0 && <div className="small saving-text">{formatBDT(Math.round(Number(trip.saving)))} less than the dearest option</div>}
          <div className={`small ${low ? 'seats-low' : 'muted'}`}><Armchair size={14} aria-hidden="true" /> {soldOut ? 'Sold out' : `${trip.available_seats} seats left`}</div>
          {soldOut
            ? <span className="btn btn-secondary" aria-disabled="true">Sold out</span>
            : <Link href={`/trips/${trip.trip_id}`} className="btn btn-primary">Select seats</Link>}
        </div>
      </div>
      {trip.via && <p className="trip-points small via-note">This coach runs {trip.origin} → {trip.destination}. Board at {trip.board_at} and choose {trip.drop_at} as your dropping point. The fare shown is for your stretch, worked out by distance.</p>}
      <p className="trip-points muted small">Boarding: {trip.boarding_points?.join(', ') || '—'} · Dropping: {trip.dropping_points?.join(', ') || '—'}</p>
    </article>
  );
}

function Results({ from, to, date }) {
  const path = `/api/search?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${date}`;
  const { loading, error, data, reload } = useApi(path, { auth: false });
  const [coach, setCoach] = useState(new Set());
  const [operator, setOperator] = useState(new Set());
  const [window_, setWindow] = useState(new Set());
  const [amenities, setAmenities] = useState(new Set());
  const [offersOnly, setOffersOnly] = useState(false);
  const [sort, setSort] = useState('recommended');

  const trips = useMemo(() => data?.trips || [], [data]);
  const offers = useMemo(() => data?.offers || [], [data]);
  const advisory = data?.trafficAdvisory || null;
  const coaches = useMemo(() => [...new Set(trips.map((t) => t.bus_type))], [trips]);
  const operators = useMemo(() => [...new Set(trips.map((t) => t.operator_name))], [trips]);
  const amenityList = useMemo(() => {
    const counts = new Map();
    for (const t of trips) {
      for (const a of (t.amenities || [])) counts.set(a, (counts.get(a) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [trips]);
  const offerCount = useMemo(() => trips.filter((t) => t.has_offer).length, [trips]);

  const visible = useMemo(() => {
    const list = trips.filter((t) =>
      (!offersOnly || t.has_offer) &&
      (!coach.size || coach.has(t.bus_type)) &&
      (!operator.size || operator.has(t.operator_name)) &&
      (!window_.size || WINDOWS.some((w) => window_.has(w.id) && w.test(dhakaHour(t.departure_at)))) &&
      (!amenities.size || [...amenities].every((a) => (t.amenities || []).includes(a))));
    const sorters = {
      recommended: compareRecommended,
      traffic: (a, b) => (b.traffic?.score ?? 0) - (a.traffic?.score ?? 0) || (a.traffic?.delayMin ?? 0) - (b.traffic?.delayMin ?? 0) || a.fare - b.fare,
      amenities: (a, b) => (b.amenities?.length || 0) - (a.amenities?.length || 0) || (b.has_offer ? 1 : 0) - (a.has_offer ? 1 : 0) || a.fare - b.fare,
      time: (a, b) => new Date(a.departure_at) - new Date(b.departure_at),
      fare: (a, b) => a.fare - b.fare,
      seats: (a, b) => b.available_seats - a.available_seats,
      duration: (a, b) => a.duration_min - b.duration_min,
    };
    return list.sort(sorters[sort] || compareRecommended);
  }, [trips, offersOnly, coach, operator, window_, amenities, sort]);

  const clearAll = () => {
    setCoach(new Set());
    setOperator(new Set());
    setWindow(new Set());
    setAmenities(new Set());
    setOffersOnly(false);
  };
  const activeFilterCount = (offersOnly ? 1 : 0) + coach.size + operator.size + window_.size + amenities.size;

  if (loading) return <div className="stack">{[0, 1, 2].map((i) => <div key={i} className="card card-pad"><Skeleton lines={4} /></div>)}</div>;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const viaCount = trips.filter((t) => t.via).length;
  const map = <RouteMap from={from} to={to} viaCount={viaCount} trips={trips} />;
  const charterPrompt = (
    <div className="card card-pad row-between charter-promo">
      <div className="stack-xs">
        <strong>Travelling with a group or planning a custom vacation?</strong>
        <span className="muted small">Request a full bus from an operator, compare total trip prices and discuss your itinerary directly.</span>
      </div>
      <Link href={{ pathname: '/charter', query: { from, to, startDate: date } }} className="btn btn-secondary btn-small">Request custom bus</Link>
    </div>
  );
  if (!trips.length) {
    return (
      <div className="stack">{map}<EmptyState icon={Bus} title={`No buses from ${from} to ${to} on this date`}>
        Try another date from the strip above, or search a different route.
      </EmptyState>{charterPrompt}</div>
    );
  }

  return (
    <div className="stack">
    {map}
    {advisory && (
      <section className="card card-pad stack-s traffic-advisor" aria-label="AI traffic and best departure time advisory">
        <div className="row-between traffic-advisor-head">
          <div className="stack-xs">
            <div className="row">
              <span className="advisor-icon" aria-hidden="true"><Sparkles size={16} /></span>
              <strong>Best time to travel (traffic forecast)</strong>
              <Badge tone="ok">Best: {advisory.bestWindowLabel}</Badge>
            </div>
            <p className="muted small">{advisory.summary}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={() => {
              setWindow(new Set([advisory.bestWindowId]));
              setSort('traffic');
            }}
          >
            Show best-time buses
          </button>
        </div>
        <div className="traffic-window-grid">
          {advisory.windows.map((w) => {
            const isBest = w.id === advisory.bestWindowId;
            return (
              <button
                key={w.id}
                type="button"
                className={`traffic-window-card traffic-w-${w.level}${isBest ? ' is-best' : ''}`}
                aria-pressed={window_.has(w.id)}
                onClick={() => setWindow(toggle(window_, w.id))}
              >
                <div className="row-between small">
                  <strong>{w.short}</strong>
                  <span className={`traffic-pill traffic-pill-${isBest ? 'clear' : w.level}`}>{isBest ? 'Best' : w.level === 'clear' ? 'Clear' : w.level === 'heavy' ? 'Heavy' : 'Slow'}</span>
                </div>
                <progress className="traffic-meter" max="100" value={w.score} aria-label={`${w.label} smoothness ${w.score} out of 100`} />
                <span className="small muted">{w.delayMin > 0 ? `~+${w.delayMin} min est. delay` : 'Minimal delay'}</span>
              </button>
            );
          })}
        </div>
        <p className="muted small">Estimated from Bookify&apos;s simulated highway traffic model (same data as the Live Map), not live GPS sensors.</p>
      </section>
    )}
    {offers.length > 0 && (
      <div className="card card-pad offer-strip" aria-label="Active offers">
        <div className="row"><Tag size={16} aria-hidden="true" /><strong>Active promo offers</strong><span className="muted small">Apply at checkout</span></div>
        <div className="row offer-strip-list">
          {offers.map((o) => (
            <span key={o.code} className="offer-chip">
              <code className="code">{o.code}</code>
              <span>{o.isPercentage ? `${o.discountValue}% off` : `${formatBDT(o.discountValue)} off`}{o.minAmount > 0 ? ` (min ${formatBDT(o.minAmount)})` : ''}</span>
            </span>
          ))}
        </div>
      </div>
    )}
    <div className="results-layout">
      <aside className="card card-pad filters stack" aria-label="Filters">
        <div className="row-between"><h3>Filters</h3>
          <button className="btn btn-ghost btn-small" onClick={clearAll}>Clear</button></div>
        {offerCount > 0 && (
          <fieldset className="filter-group"><legend>Offers</legend>
            <label className="checkbox"><input type="checkbox" checked={offersOnly} onChange={(e) => setOffersOnly(e.target.checked)} />Special offers only ({offerCount})</label>
          </fieldset>
        )}
        {amenityList.length > 0 && (
          <fieldset className="filter-group"><legend>Amenities</legend>
            {amenityList.map(([a, count]) => (
              <label key={a} className="checkbox"><input type="checkbox" checked={amenities.has(a)} onChange={() => setAmenities(toggle(amenities, a))} />{a} <span className="muted small">({count})</span></label>
            ))}
          </fieldset>
        )}
        <fieldset className="filter-group"><legend>Coach type</legend>
          {coaches.map((c) => <label key={c} className="checkbox"><input type="checkbox" checked={coach.has(c)} onChange={() => setCoach(toggle(coach, c))} />{COACH_LABEL[c] || c}</label>)}
        </fieldset>
        <fieldset className="filter-group"><legend>Departure time</legend>
          {WINDOWS.map((w) => <label key={w.id} className="checkbox"><input type="checkbox" checked={window_.has(w.id)} onChange={() => setWindow(toggle(window_, w.id))} />{w.label}</label>)}
        </fieldset>
        <fieldset className="filter-group"><legend>Operator</legend>
          {operators.map((o) => <label key={o} className="checkbox"><input type="checkbox" checked={operator.has(o)} onChange={() => setOperator(toggle(operator, o))} />{o}</label>)}
        </fieldset>
      </aside>
      <section className="stack" aria-live="polite">
        <div className="row-between">
          <p className="strong">{visible.length} of {trips.length} bus{trips.length === 1 ? '' : 'es'}</p>
          <label className="row small">Sort by
            <select className="select select-small" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recommended">Best offers &amp; amenities</option>
              <option value="traffic">Least traffic (best time)</option>
              <option value="amenities">Most amenities</option>
              <option value="fare">Lowest fare</option>
              <option value="time">Earliest departure</option>
              <option value="duration">Shortest trip</option>
              <option value="seats">Most seats left</option>
            </select>
          </label>
        </div>
        {(offerCount > 0 || amenityList.length > 0) && (
          <div className="quick-filter-bar" aria-label="Quick filters">
            {offerCount > 0 && (
              <button type="button" className="chip chip-sm" aria-pressed={offersOnly} onClick={() => setOffersOnly((v) => !v)}>
                <Tag size={13} aria-hidden="true" /> Offers ({offerCount})
              </button>
            )}
            {amenityList.slice(0, 6).map(([a, count]) => (
              <button key={a} type="button" className="chip chip-sm" aria-pressed={amenities.has(a)} onClick={() => setAmenities(toggle(amenities, a))}>
                {a} ({count})
              </button>
            ))}
            {activeFilterCount > 0 && (
              <button type="button" className="btn btn-ghost btn-small" onClick={clearAll}>Reset ({activeFilterCount})</button>
            )}
          </div>
        )}
        {visible.length ? visible.map((t) => <TripCard key={t.trip_id} trip={t} />) : (
          <EmptyState title="No buses match these filters">Clear a filter to see more buses.</EmptyState>
        )}
        {charterPrompt}
      </section>
    </div>
    </div>
  );
}

export default function Search() {
  const { isReady, query } = useRouter();
  const { from, to, date } = query;
  const ready = isReady && typeof from === 'string' && typeof to === 'string' && typeof date === 'string';
  const [showFinder, setShowFinder] = useState(false);
  return (
    <>
      <Head><title>{ready ? `${from} to ${to} buses · Bookify` : 'Search buses · Bookify'}</title></Head>
      <div className="search-bar-band">
        <div className="container stack">
          <SearchForm compact initial={ready ? { from, to, date } : {}} />
          <div className="row-between search-band-tools">
            {ready ? <DateStrip from={from} to={to} date={date} /> : <span />}
            <button
              type="button"
              className="btn btn-secondary btn-small"
              aria-expanded={showFinder}
              onClick={() => setShowFinder((v) => !v)}
            >
              <MapPin size={14} aria-hidden="true" />
              {showFinder ? 'Hide map finder' : 'Pick stops on map'}
            </button>
          </div>
          {showFinder && <MapStopFinder initialFrom={ready ? from : undefined} initialTo={ready ? to : undefined} date={ready ? date : undefined} />}
        </div>
      </div>
      <div className="container section-tight">
        {!isReady ? <Skeleton lines={5} /> : ready ? (
          <>
            <h1 className="results-title">{from} <ArrowRight size={22} aria-hidden="true" /> {to}</h1>
            <p className="muted results-sub">{formatDate(date + 'T12:00:00+06:00')}</p>
            <Results from={from} to={to} date={date} />
          </>
        ) : (
          <EmptyState icon={Bus} title="Where are you travelling?">Choose your cities and date above to see available buses.</EmptyState>
        )}
      </div>
    </>
  );
}
