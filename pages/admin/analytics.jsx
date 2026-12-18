import AdminShell from '../../src/components/AdminShell.jsx';
import AnalyticsView from '../../src/components/AnalyticsView.jsx';

export default function Analytics() {
  return <AdminShell title="Analytics" subtitle="Revenue, seats filled and refunds across all operators. Select a route to see its weekday demand."><AnalyticsView endpoint="/api/admin/analytics" /></AdminShell>;
}
