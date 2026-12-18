import OperatorShell from '../../src/components/OperatorShell.jsx';
import AnalyticsView from '../../src/components/AnalyticsView.jsx';

export default function Analytics() {
  return <OperatorShell title="Analytics" subtitle="How your routes sell. Select a route to see which weekdays fill up and which stay empty."><AnalyticsView endpoint="/api/operator/analytics" /></OperatorShell>;
}
