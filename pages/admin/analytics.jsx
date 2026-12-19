import AdminShell from '../../src/components/AdminShell.jsx';
import AnalyticsView from '../../src/components/AnalyticsView.jsx';
import DelayAnalyticsPanel from '../../src/components/DelayAnalyticsPanel.jsx';

export default function Analytics() {
  return (
    <AdminShell title="Analytics" subtitle="Revenue, seats filled, refunds and ML route delay intelligence across all operators.">
      <AnalyticsView endpoint="/api/admin/analytics" />
      <DelayAnalyticsPanel endpoint="/api/admin/delay-analytics" admin />
    </AdminShell>
  );
}
