import React, { useEffect, useState } from 'react';
import { LayoutShell } from '@/studio/components/LayoutShell';
import { AnalyticsPage } from '@/studio/pages/AnalyticsPage';
import { DashboardPage } from '@/studio/pages/DashboardPage';
import { ExamStudioPage } from '@/studio/pages/ExamStudioPage';
import { HistoryPage } from '@/studio/pages/HistoryPage';
import { MyResourcesPage } from '@/studio/pages/MyResourcesPage';
import { PyqExplorerPage } from '@/studio/pages/PyqExplorerPage';
import { SettingsPage } from '@/studio/pages/SettingsPage';
import { useStudioStore } from '@/studio/store/useStudioStore';
import './studio.css';

/** AI Exam Studio, the `/studio` section of the website. Signing in is ANVIL ID's. */
export const StudioApp: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { activeNav, bootstrap } = useStudioStore();
  // The store outlives this page. Nothing is shown until we know who is signed in now.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void bootstrap().finally(() => setReady(true));
  }, [bootstrap]);

  return (
    <LayoutShell onNavigate={onNavigate}>
      {!ready ? (
        <p className="text-xs text-[#9CA3AF]">Loading your workspace…</p>
      ) : (
        <>
          {activeNav === 'dashboard' && <DashboardPage />}
          {activeNav === 'studio' && <ExamStudioPage />}
          {activeNav === 'resources' && <MyResourcesPage />}
          {activeNav === 'pyq-explorer' && <PyqExplorerPage />}
          {activeNav === 'history' && <HistoryPage />}
          {activeNav === 'analytics' && <AnalyticsPage />}
          {activeNav === 'settings' && <SettingsPage />}
        </>
      )}
    </LayoutShell>
  );
};

export default StudioApp;
