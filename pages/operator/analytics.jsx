import OperatorShell from '../../src/components/OperatorShell.jsx';
import AnalyticsView from '../../src/components/AnalyticsView.jsx';
import AdvisorPanel from '../../src/components/AdvisorPanel.jsx';

export default function Analytics() {
  return (
    <OperatorShell title="Analytics" subtitle="AI fleet optimization, route revenue and weekday demand insights.">
      <div className="stack">
        <AdvisorPanel />
        <AnalyticsView endpoint="/api/operator/analytics" />
      </div>
    </OperatorShell>
  );
}
