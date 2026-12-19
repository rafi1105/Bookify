import OperatorShell from '../../src/components/OperatorShell.jsx';
import ProxyLogsView from '../../src/components/ProxyLogsView.jsx';

export default function OperatorProxies() {
  return (
    <OperatorShell
      title="Proxy logs"
      subtitle="Track every single-trip proxy swap and deadhead rescue run. Active proxy buses appear in purple with dashed routes on the Live Map."
    >
      <ProxyLogsView endpoint="/api/operator/proxies" />
    </OperatorShell>
  );
}
