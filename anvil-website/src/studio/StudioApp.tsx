import React, { useEffect, useState } from 'react';
import { LayoutShell } from '@/studio/components/LayoutShell';
import { DashboardPage } from '@/studio/pages/DashboardPage';
import { ExamStudioPage } from '@/studio/pages/ExamStudioPage';
import { HistoryPage } from '@/studio/pages/HistoryPage';
import { MyResourcesPage } from '@/studio/pages/MyResourcesPage';
import { PyqExplorerPage } from '@/studio/pages/PyqExplorerPage';
import { useStudioStore } from '@/studio/store/useStudioStore';
import '@/home/home.css';
import './studio.css';

/** Exam Studio, the `/studio` section of the website. Signing in is the website's. */
export const StudioApp: React.FC<{ onNavigate: (path: string) => void }> = ({ onNavigate }) => {
  const { activeNav, bootstrap } = useStudioStore();
  // The store outlives this page. Nothing is shown until we know who is signed in now.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void bootstrap().finally(() => setReady(true));
  }, [bootstrap]);

  if (!ready) return <div className="min-h-screen bg-[#111111]" />;

  return (
    <LayoutShell onNavigate={onNavigate}>
      {activeNav === 'dashboard' && <DashboardPage />}
      {activeNav === 'studio' && <ExamStudioPage />}
      {activeNav === 'resources' && <MyResourcesPage />}
      {activeNav === 'pyq-explorer' && <PyqExplorerPage />}
      {activeNav === 'history' && <HistoryPage />}
    </LayoutShell>
  );
};

export default StudioApp;
