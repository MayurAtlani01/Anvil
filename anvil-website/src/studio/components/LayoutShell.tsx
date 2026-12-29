import React, { useEffect } from 'react';
import { BarChart3, FileStack, Home, Layers, PenLine } from 'lucide-react';
import { SparkCanvas } from '@/home/SparkCanvas';
import { useStudioStore } from '@/studio/store/useStudioStore';
import { getWorkspaceId, setWorkspaceId } from '@/studio/services/studioApi';
import { Button, Notice } from '@/studio/components/ui';
import type { NavPageId } from '@/studio/types/studio';

const NAV_ITEMS: Array<{ id: NavPageId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Home', icon: Home },
  { id: 'studio', label: 'New Paper', icon: PenLine },
  { id: 'resources', label: 'My PDFs', icon: FileStack },
  { id: 'pyq-explorer', label: 'Past Papers', icon: Layers },
  { id: 'history', label: 'Results', icon: BarChart3 },
];

interface LayoutShellProps {
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export const LayoutShell: React.FC<LayoutShellProps> = ({ onNavigate, children }) => {
  const { activeNav, studioStep, setActiveNav, newPaper, authUser, authRequired, workspaces, errorMessage, bootstrap } =
    useStudioStore();
  // Past papers can be explored without an account. Everything else uses the website's own login.
  const needsLogin = authRequired && !errorMessage && activeNav !== 'pyq-explorer';
  // Nothing but the questions and the clock during an exam.
  const inExam = activeNav === 'studio' && studioStep === 'exam';

  useEffect(() => {
    if (!needsLogin) return;
    const next = new URLSearchParams({ next: `/studio${window.location.search}` });
    // Replaced, so Back does not return here and bounce to the login again.
    window.location.replace(`/login?${next}`);
  }, [needsLogin]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeNav, studioStep]);

  const go = (id: NavPageId) => (id === 'studio' ? newPaper() : setActiveNav(id));

  if (needsLogin) return <div className="min-h-screen bg-[#111111]" />;

  return (
    <div className="studio relative min-h-screen bg-[#111111] text-[#F5F5F5]">
      <SparkCanvas />
      {!inExam && (
        <>
          <header className="no-print sticky top-0 z-40 bg-[#111111]/90 backdrop-blur-md border-b border-[#222222]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-12 py-3.5 flex items-center justify-between gap-4">
              <button type="button" onClick={() => onNavigate('/')} aria-label="ANVIL home" className="flex items-center gap-2.5 cursor-pointer">
                <img src="/icons/a-logo.png" alt="" className="w-8 h-8 rounded-lg bg-[#1D1D1D] border border-[#2A2A2A] p-1" />
                <span className="font-extrabold text-lg tracking-[0.15em]">ANVIL</span>
              </button>

              <nav aria-label="Exam Studio" className="hidden md:flex items-center gap-7 text-sm font-medium">
                {NAV_ITEMS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => go(id)}
                    aria-current={activeNav === id ? 'page' : undefined}
                    className="text-[#A7A7A7] hover:text-[#F5F5F5] aria-[current=page]:text-[#FF6B5A] aria-[current=page]:font-bold transition-colors cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </nav>

              <div className="flex items-center gap-2">
                {workspaces.length > 1 && (
                  <select
                    aria-label="Active workspace"
                    value={getWorkspaceId()}
                    onChange={(e) => {
                      setWorkspaceId(e.target.value);
                      void bootstrap();
                    }}
                    className="h-10 max-w-36 rounded-full bg-[#1D1D1D] border border-[#2A2A2A] px-3 text-sm"
                  >
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                )}
                <Button look="plain" onClick={() => onNavigate(authUser ? '/account' : '/login')} className="h-10">
                  {authUser ? 'My Account' : 'Log In'}
                </Button>
              </div>
            </div>
          </header>

          <nav
            aria-label="Exam Studio, bottom bar"
            className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 bg-[#111111]/95 backdrop-blur-md border-t border-[#222222] pb-[env(safe-area-inset-bottom)]"
          >
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => go(id)}
                aria-current={activeNav === id ? 'page' : undefined}
                className="py-2.5 flex flex-col items-center gap-1 text-[11px] font-semibold text-[#A7A7A7] aria-[current=page]:text-[#FF6B5A] cursor-pointer"
              >
                <Icon className="w-5 h-5" />
                {label}
              </button>
            ))}
          </nav>
        </>
      )}

      <main className={`relative mx-auto w-full max-w-5xl px-4 sm:px-6 space-y-8 ${inExam ? 'py-5' : 'pt-8 sm:pt-12 pb-28 md:pb-16'}`}>
        {errorMessage && (
          <Notice>
            {errorMessage}{' '}
            <Button look="quiet" onClick={() => void bootstrap()}>
              Try again
            </Button>
          </Notice>
        )}
        {(authUser || activeNav === 'pyq-explorer') && children}
      </main>
    </div>
  );
};
