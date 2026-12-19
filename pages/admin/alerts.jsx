import AdminShell from '../../src/components/AdminShell.jsx';
import IncidentBoard from '../../src/components/IncidentAlerts.jsx';

export default function AdminAlerts() {
  return (
    <AdminShell title="Alerts" subtitle="Live accidents, breakdowns, and heavy-traffic reports across all operators. Coordinate standby bus swaps or resolve cleared incidents.">
      <IncidentBoard endpoint="/api/admin/incidents" busPatchUrl={(id) => `/api/admin/buses/${id}`} admin />
    </AdminShell>
  );
}
