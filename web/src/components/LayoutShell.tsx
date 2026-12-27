import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Clock,
  FileStack,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { useStudioStore } from '@/store/useStudioStore';
import type { NavPageId } from '@/types/studio';

interface NavItem {
  id: NavPageId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', description: 'Workspace overview', icon: LayoutDashboard },
  { id: 'studio', label: 'AI Exam Studio', description: 'Generate, take & grade mocks', icon: GraduationCap },
  { id: 'resources', label: 'My Resources', description: 'Syllabus, notes & PYQ PDFs', icon: FileStack },
  { id: 'pyq-explorer', label: 'PYQ Pattern Explorer', description: 'Multi-PDF trend analysis', icon: Layers },
  { id: 'history', label: 'Exam History', description: 'Past papers & attempts', icon: Clock },
  { id: 'analytics', label: 'Performance Analytics', description: 'Topic accuracy & progress', icon: BarChart3 },
  { id: 'settings', label: 'Settings', description: 'Backend & workspace sync', icon: Settings },
];

export const LayoutShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeNav,
    setActiveNav,
    capabilities,
    authUser,
    authRequired,
    loginUser,
    registerUser,
    logoutUser,
    isBootstrapping,
    errorMessage,
    clearError,
    bootstrap,
  } = useStudioStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [fullNameInput, setFullNameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authErr, setAuthErr] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr(null);
    setAuthSubmitting(true);
    try {
      if (authMode === 'login') {
        await loginUser(emailInput.trim(), passwordInput);
      } else {
        await registerUser(emailInput.trim(), fullNameInput.trim(), passwordInput);
      }
      setPasswordInput('');
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const currentNav = NAV_ITEMS.find((item) => item.id === activeNav) || NAV_ITEMS[0];

  const handleSelectNav = (id: NavPageId) => {
    setActiveNav(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#0B0D10] text-[#F3F4F6] flex flex-col lg:flex-row">
      {/* Desktop & Mobile Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-64 bg-[#12151A] border-r border-[#252A34] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-[#252A34] flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleSelectNav('dashboard')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="w-8 h-8 rounded-lg bg-[#34D399]/15 border border-[#34D399]/35 flex items-center justify-center text-[#34D399]">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">ANVIL Web</div>
              <div className="text-[11px] text-[#9CA3AF]">AI Exam Studio</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-[#1D222B]"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                  active
                    ? 'bg-[#34D399]/12 text-[#34D399] border border-[#34D399]/30'
                    : 'text-[#9CA3AF] hover:text-[#F3F4F6] hover:bg-[#171B22] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <div className="min-w-0">
                  <div className={`text-xs font-semibold truncate ${active ? 'text-[#34D399]' : 'text-[#E5E7EB]'}`}>
                    {item.label}
                  </div>
                  <div className="text-[10px] text-[#6B7280] truncate">{item.description}</div>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#252A34] space-y-2.5">
          <div className="rounded-xl bg-[#171B22] border border-[#252A34] p-3 text-[11px] space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#9CA3AF] font-medium">Backend</span>
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  capabilities ? 'text-[#34D399]' : 'text-amber-400'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    capabilities ? 'bg-[#34D399]' : 'bg-amber-400'
                  }`}
                />
                {capabilities ? 'Connected' : 'Offline'}
              </span>
            </div>
            {capabilities && (
              <>
                <div className="flex items-center justify-between text-[#9CA3AF]">
                  <span>Database</span>
                  <span className="font-mono text-[#E5E7EB] uppercase">{capabilities.databaseDialect}</span>
                </div>
                <div className="flex items-center justify-between text-[#9CA3AF]">
                  <span>AI Engine</span>
                  <span
                    className={`font-medium ${
                      capabilities.aiConfigured ? 'text-[#34D399]' : 'text-amber-400'
                    }`}
                  >
                    {capabilities.aiConfigured ? capabilities.aiProvider : 'Unconfigured'}
                  </span>
                </div>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 text-[10px] text-[#6B7280] px-1">
            <Sparkles className="w-3 h-3 text-[#34D399] shrink-0" />
            <span>Companion to ANVIL Chrome Extension</span>
          </div>
        </div>
      </aside>

      {/* Mobile Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-20 bg-[#0B0D10]/90 backdrop-blur border-b border-[#252A34] px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg bg-[#171B22] border border-[#252A34] text-[#E5E7EB]"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-white truncate">{currentNav.label}</h1>
              <p className="text-xs text-[#9CA3AF] truncate">{currentNav.description}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {authUser && (
              <span className="hidden md:inline text-xs text-[#9CA3AF]">
                {authUser.fullName}
              </span>
            )}
            <button
              type="button"
              onClick={() => void bootstrap()}
              disabled={isBootstrapping}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171B22] hover:bg-[#1D222B] border border-[#252A34] text-xs font-medium text-[#E5E7EB] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBootstrapping ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            {authUser && (
              <button
                type="button"
                onClick={() => void logoutUser()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171B22] hover:bg-[#1D222B] border border-[#252A34] text-xs font-medium text-[#E5E7EB]"
                title="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </header>

        {errorMessage && (
          <div className="no-print mx-4 sm:mx-6 mt-4 rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 flex items-start justify-between gap-3">
            <p className="text-xs text-rose-200 leading-relaxed">{errorMessage}</p>
            <button
              type="button"
              onClick={clearError}
              className="text-rose-300 hover:text-white shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto">
          {authRequired && activeNav !== 'pyq-explorer' && activeNav !== 'settings' ? (
            <div className="max-w-md mx-auto mt-8 rounded-2xl bg-[#12151A] border border-[#252A34] p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-white">
                  {authMode === 'login' ? 'Sign in to AI Exam Studio' : 'Create Studio Account'}
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-1">
                  Your study PDFs, mock exams, handwritten answer sheets, and evaluations are privately isolated to your account.
                </p>
              </div>

              {authErr && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
                  {authErr}
                </div>
              )}

              <form onSubmit={handleAuthSubmit} className="space-y-3">
                {authMode === 'register' && (
                  <input
                    type="text"
                    required
                    minLength={2}
                    placeholder="Full Name"
                    value={fullNameInput}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs text-white"
                  />
                )}
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs text-white"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Password (min 8 chars)"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full py-2.5 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90 disabled:opacity-50"
                >
                  {authSubmitting ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Create Account'}
                </button>
              </form>

              <div className="text-center text-xs text-[#9CA3AF]">
                {authMode === 'login' ? (
                  <button type="button" onClick={() => setAuthMode('register')} className="text-[#34D399] hover:underline">
                    New to ANVIL Studio? Create an account
                  </button>
                ) : (
                  <button type="button" onClick={() => setAuthMode('login')} className="text-[#34D399] hover:underline">
                    Already have an account? Sign in
                  </button>
                )}
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
};
