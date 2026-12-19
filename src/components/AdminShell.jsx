import Head from 'next/head';
import { ArrowRightLeft, Bell, Ticket, Bus, CalendarClock, Radio, ClipboardCheck, LayoutDashboard, RotateCcw, Users, MapPinned, BarChart3, Tag, Route as RouteIcon } from 'lucide-react';
import Shell from './Shell.jsx';
import { IncidentBanner } from './IncidentAlerts.jsx';
import MiniLiveMapDock from './map/MiniLiveMapDock.jsx';
import { ROLE_ADMIN } from '../lib/roles.js';

const LINKS = [
  { href: '/admin', label: 'Overview', exact: true, icon: LayoutDashboard },
  { href: '/admin/alerts', label: 'Alerts', icon: Bell },
  { href: '/admin/proxies', label: 'Proxy logs', icon: ArrowRightLeft },
  { href: '/admin/operators', label: 'Operators', icon: Users },
  { href: '/admin/approvals', label: 'Route approvals', icon: ClipboardCheck },
  { href: '/admin/stop-fares', label: 'Stop fares', icon: RouteIcon },
  { href: '/admin/coupons', label: 'Coupons', icon: Tag },
  { href: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/admin/fleet', label: 'Fleet playground', icon: Radio },
  { href: '/admin/live-map', label: 'Live map', icon: MapPinned },
  { href: '/admin/buses', label: 'Buses', icon: Bus },
  { href: '/admin/trips', label: 'Trips', icon: CalendarClock },
  { href: '/admin/bookings', label: 'Bookings', icon: Ticket },
  { href: '/admin/refunds', label: 'Refunds', icon: RotateCcw },
];

export default function AdminShell({ title, subtitle, actions, children }) {
  return (
    <Shell role={ROLE_ADMIN} title="Administration" links={LINKS}>
      <Head><title>{title} · Admin · Bookify</title></Head>
      <div className="dash-head"><div className="stack-s"><h1 className="dash-title">{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>{actions && <div className="dash-actions">{actions}</div>}</div>
      <IncidentBanner endpoint="/api/admin/incidents" alertsHref="/admin/alerts" admin />
      {children}
      <MiniLiveMapDock liveMapHref="/admin/live-map" />
    </Shell>
  );
}
