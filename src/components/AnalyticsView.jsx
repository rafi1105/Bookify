import { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import DataTable from './DataTable.jsx';
import { EmptyState, ErrorState, Skeleton } from './ui.jsx';
import { formatBDT } from '../lib/format.js';
import { useApi } from '../lib/useApi.js';
import { WEEKDAYS, byRoute, demandAdvice, summarise } from '../lib/insights.js';

const pct = (v) => `${Math.round(v * 100)}%`;

// Revenue, occupancy and refunds by route, plus a weekday demand view and plain-language advice for one route.
export default function AnalyticsView({ endpoint }) {
  const [days, setDays] = useState(30);
  const [routeId, setRouteId] = useState('');
  const { loading, error, data, reload } = useApi(`${endpoint}?days=${days}${routeId ? `&route=${routeId}` : ''}`);
  const routes = useMemo(() => byRoute(data?.rows || []), [data]);
  const total = useMemo(() => summarise(data?.rows || []), [data]);
  const selected = routes.find((r) => r.route_id === routeId);
  const advice = selected && data ? demandAdvice(data.demand, selected.route_name) : [];

  const columns = [
    { key: 'route', label: 'Route', sort: (r) => r.route_name, render: (r) => <button type="button" className="btn btn-ghost btn-small" onClick={() => setRouteId(r.route_id === routeId ? '' : r.route_id)}>{r.route_name}</button> },
    { key: 'trips', label: 'Trips', sort: (r) => r.trips, render: (r) => r.trips },
    { key: 'occ', label: 'Seats filled', sort: (r) => r.occupancy, render: (r) => <>{pct(r.occupancy)}<div className="muted small">{r.seats_sold} of {r.seats_total}</div></> },
    { key: 'rev', label: 'Revenue', sort: (r) => r.revenue, render: (r) => formatBDT(r.revenue) },
    { key: 'ref', label: 'Refunds', sort: (r) => r.refunds, render: (r) => formatBDT(r.refunds) },
  ];
  const demand = data?.demand || [];

  return (
    <div className="stack">
      <div className="row">
        <label className="small" htmlFor="an-days">Period</label>
        <select id="an-days" className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
        </select>
      </div>
      {loading && !data ? <Skeleton lines={5} /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <>
          <div className="grid-stats">
            <div className="card card-pad"><div className="muted small">Revenue</div><strong className="stat-value">{formatBDT(total.revenue)}</strong></div>
            <div className="card card-pad"><div className="muted small">Seats filled</div><strong className="stat-value">{pct(total.occupancy)}</strong><div className="muted small">{total.sold} of {total.total}</div></div>
            <div className="card card-pad"><div className="muted small">Refunded</div><strong className="stat-value">{formatBDT(total.refunds)}</strong><div className="muted small">{pct(total.refundRate)} of sales</div></div>
          </div>
          <DataTable rows={routes} columns={columns} initialSort={{ key: 'rev', dir: 'desc' }} empty={<EmptyState icon={BarChart3} title="No trips in this period" />} />
          {selected && (
            <section className="card card-pad stack" aria-label={`Demand by weekday for ${selected.route_name}`}>
              <h3>{selected.route_name}: usual demand by weekday</h3>
              <p className="muted small">Average share of seats filled over the last 8 weeks. Recent weeks count more.</p>
              {demand.length ? (
                <ul className="demand-bars">
                  {demand.map((d) => (
                    <li key={d.dow}><span className="demand-day">{WEEKDAYS[d.dow].slice(0, 3)}</span>
                      <progress max="1" value={Number(d.occupancy)} aria-label={`${WEEKDAYS[d.dow]} ${pct(Number(d.occupancy))}`} />
                      <span className="small">{pct(Number(d.occupancy))} · {d.trips} trips</span></li>
                  ))}
                </ul>
              ) : <p className="muted">Not enough finished trips on this route yet.</p>}
              {advice.map((a) => <p key={a} className="advice">{a}</p>)}
            </section>
          )}
        </>
      )}
    </div>
  );
}
