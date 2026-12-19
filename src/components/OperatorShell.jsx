import { useRouter } from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowRightLeft, Bell, BarChart3, Ticket, Bus, CalendarClock, LayoutDashboard, MessageSquare, Radio, Route as RouteIcon, MapPinned } from 'lucide-react';
import Shell from './Shell.jsx';
import { Alert } from './ui.jsx';
import { IncidentBanner } from './IncidentAlerts.jsx';
import MiniLiveMapDock from './map/MiniLiveMapDock.jsx';
import { ROLE_VENDOR } from '../lib/roles.js';
import { useApi } from '../lib/useApi.js';

const LINKS = [
  { href: '/operator', label: 'Overview', exact: true, icon: LayoutDashboard },
  { href: '/operator/alerts', label: 'Alerts', icon: Bell },
  { href: '/operator/proxies', label: 'Proxy logs', icon: ArrowRightLeft },
  { href: '/operator/playground', label: 'Fleet playground', icon: Radio },
  { href: '/operator/live-map', label: 'Live map', icon: MapPinned },
  { href: '/operator/buses', label: 'Buses', icon: Bus },
  { href: '/operator/routes', label: 'Routes and fares', icon: RouteIcon },
  { href: '/operator/stop-fares', label: 'Stop fares', icon: RouteIcon },
  { href: '/operator/trips', label: 'Trips', icon: CalendarClock },
  { href: '/operator/bookings', label: 'Bookings', icon: Ticket },
  { href: '/operator/charters', label: 'Charter requests', icon: MessageSquare },
  { href: '/operator/reports', label: 'Sales reports', icon: BarChart3 },
  { href: '/operator/analytics', label: 'Analytics', icon: BarChart3 },
];

function Banner() {
  const { pathname } = useRouter();
  const { data } = useApi('/api/operator/me');
  const alerts = useApi('/api/operator/notifications');
  return (
    <>
      {data && data.status !== 'ACTIVE' && <Alert kind="error">Your operator account is suspended. Existing tickets stay valid; new sales are closed. Contact support.</Alert>}
      <IncidentBanner endpoint="/api/operator/incidents" alertsHref="/operator/alerts" />
      {alerts.data?.unread > 0 && pathname !== '/operator/alerts' && (
        <Alert kind="warn">{alerts.data.unread} of your trips {alerts.data.unread === 1 ? 'is' : 'are'} running late. <Link href="/operator/alerts">See alerts and free buses</Link></Alert>
      )}
    </>
  );
}

export default function OperatorShell({ title, subtitle, actions, children }) {
  return (
    <Shell role={ROLE_VENDOR} title="Operator" links={LINKS}>
      <Head><title>{title} · Operator · Bookify</title></Head>
      <div className="dash-head"><div className="stack-s"><h1 className="dash-title">{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>{actions && <div className="dash-actions">{actions}</div>}</div>
      <Banner />
      {children}
      <MiniLiveMapDock liveMapHref="/operator/live-map" />
    </Shell>
  );
}
