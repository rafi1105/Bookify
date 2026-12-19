import AdminShell from '../../src/components/AdminShell.jsx';
import ProxyLogsView from '../../src/components/ProxyLogsView.jsx';

export default function AdminProxies() {
  return (
    <AdminShell
      title="Proxy logs"
      subtitle="Audit every cross-fleet proxy swap and empty deadhead rescue run across all operators."
    >
      <ProxyLogsView endpoint="/api/admin/proxies" admin />
    </AdminShell>
  );
}
