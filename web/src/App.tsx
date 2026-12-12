import React, { useEffect } from 'react';
import { LayoutShell } from '@/components/LayoutShell';
import { AnalyticsPage } from '@/pages/AnalyticsPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ExamStudioPage } from '@/pages/ExamStudioPage';
import { HistoryPage } from '@/pages/HistoryPage';
import { MyResourcesPage } from '@/pages/MyResourcesPage';
import { PyqExplorerPage } from '@/pages/PyqExplorerPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { useStudioStore } from '@/store/useStudioStore';

export const App: React.FC = () => {
  const { activeNav, bootstrap } = useStudioStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <LayoutShell>
      {activeNav === 'dashboard' && <DashboardPage />}
      {activeNav === 'studio' && <ExamStudioPage />}
      {activeNav === 'resources' && <MyResourcesPage />}
      {activeNav === 'pyq-explorer' && <PyqExplorerPage />}
      {activeNav === 'history' && <HistoryPage />}
      {activeNav === 'analytics' && <AnalyticsPage />}
      {activeNav === 'settings' && <SettingsPage />}
    </LayoutShell>
  );
};

export default App;
