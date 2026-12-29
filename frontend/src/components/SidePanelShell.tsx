import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Settings, User, X } from 'lucide-react';
import logoImg from '@/assets/logo.png';
import { useAuthStore } from '@/store/useAuthStore';
import { ExamSectionId, HOME_VIEW, resolveExamSection, useModeStore } from '@/store/useModeStore';
import { storage } from '@/services/storage/storage';
import { Mode } from '@/types';
import { ExamView } from '@/modes/exam/ExamView';
import { ReadingPages } from '@/panel/ReadingPages';
import { InterviewPages } from '@/panel/InterviewPages';
import { SettingsDialog } from '@/panel/SettingsDialog';
import { IconButton } from '@/panel/ui';
import { loadReadingData, useSidePanelLink } from '@/panel/useSidePanelLink';
import { cn } from '@/utils/cn';
import { AuthModal } from './AuthModal';

const MODES: Array<{ id: Mode; label: string }> = [
  { id: 'reading', label: 'Reading' },
  { id: 'exam', label: 'Exam' },
  { id: 'interview', label: 'Interview' },
];

/** Pages with a list worth searching, and what to call it. */
const SEARCHABLE: Record<string, string> = {
  'reading/notes': 'Search notes',
  'reading/bookmarks': 'Search saved pages',
  'reading/flashcards': 'Search cards',
  'exam/syllabus': 'Search syllabus',
  'exam/formulas': 'Search formulas',
  'exam/pyqs': 'Search questions',
  'exam/patterns': 'Search past questions',
  'exam/revision': 'Search notes',
  'exam/quizzes': 'Search quizzes',
  'interview/questions': 'Search questions',
  'interview/history': 'Search rounds',
};

export const SidePanelShell: React.FC = () => {
  const { mode, subView, setMode, setSubView } = useModeStore();
  const { user, isAuthenticated, hydrate: hydrateAuth } = useAuthStore();

  const [showSettings, setShowSettings] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pageToolsOn, setPageToolsOn] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLElement>(null);

  const page = `${mode}/${subView}`;
  const searchLabel = SEARCHABLE[page];

  useSidePanelLink(useCallback(() => setShowSettings(true), []));

  useEffect(() => {
    void hydrateAuth();
    void storage.get<boolean>('anvil_reading_focus', true).then((on) => setPageToolsOn(on !== false));
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const handleChange = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      if (changes.anvil_reading_focus) setPageToolsOn(changes.anvil_reading_focus.newValue !== false);
    };
    chrome.storage.onChanged.addListener(handleChange);
    return () => chrome.storage.onChanged.removeListener(handleChange);
  }, [hydrateAuth]);

  // Signing in or out changes whose data is shown
  useEffect(loadReadingData, [user?.id]);

  // Every page starts at its top, without the previous page's search
  useEffect(() => {
    setSearchQuery('');
    setShowSearch(false);
    scrollRef.current?.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    if (showSearch) searchRef.current?.focus();
  }, [showSearch]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (!searchLabel) return;
      setShowSearch(true);
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchLabel]);

  const closeSearch = () => {
    setSearchQuery('');
    setShowSearch(false);
  };

  const selectMode = (next: Mode) => {
    setMode(next);
    if (next !== mode && typeof chrome !== 'undefined') {
      chrome.runtime?.sendMessage({ type: 'ACTIVATE_MODE', mode: next }).catch(() => {});
    }
  };

  const togglePageTools = async (on: boolean) => {
    setPageToolsOn(on);
    await storage.set('anvil_reading_focus', on);
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) return;
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs[0]?.id;
      if (tabId) chrome.tabs.sendMessage(tabId, { type: 'SET_READING_FOCUS', enabled: on }).catch(() => {});
    });
  };

  const openExamSection = useCallback(
    (section: ExamSectionId | typeof HOME_VIEW) => setSubView(section),
    [setSubView],
  );

  return (
    <div className="relative flex flex-col h-screen w-full overflow-hidden bg-canvas text-ink font-sans">
      <header className="px-4 pt-3 shrink-0">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => setSubView(HOME_VIEW)}
            className="flex items-center gap-2 rounded-lg"
            aria-label="ANVIL home"
          >
            <img src={logoImg} alt="" className="w-8 h-8 object-contain" />
            <span className="text-lg font-black tracking-[-0.03em]">ANVIL</span>
          </button>
          <div className="flex items-center ml-auto -mr-2">
            {searchLabel && !showSearch && (
              <IconButton icon={Search} label={searchLabel} onClick={() => setShowSearch(true)} />
            )}
            <IconButton icon={Settings} label="Settings" onClick={() => setShowSettings(true)} />
            <IconButton
              icon={User}
              label={
                isAuthenticated ? `Signed in as ${user?.anvilId ?? user?.email ?? 'ANVIL ID'}` : 'Sign in'
              }
              className={isAuthenticated ? '!text-accent' : undefined}
              onClick={() => setShowAccount(true)}
            />
          </div>
        </div>

        <nav
          aria-label="Mode"
          className="grid grid-cols-3 gap-1 mt-3 p-1 rounded-full bg-card border border-line"
        >
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={mode === item.id ? 'page' : undefined}
              onClick={() => selectMode(item.id)}
              className={cn(
                'h-9 rounded-full text-sm font-bold transition',
                mode === item.id ? 'bg-accent text-on-accent' : 'text-soft hover:text-ink',
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {searchLabel && showSearch && (
          <div className="relative mt-3">
            <Search className="absolute left-3.5 top-3 w-4 h-4 text-faint" />
            <input
              ref={searchRef}
              type="text"
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && closeSearch()}
              className="w-full h-10 rounded-full border border-line bg-card pl-10 pr-10 text-sm text-ink placeholder:text-faint"
            />
            <IconButton
              icon={X}
              label="Close search"
              className="absolute right-0.5 top-0.5"
              onClick={closeSearch}
            />
          </div>
        )}
      </header>

      {subView === HOME_VIEW && <div className="home-glow" aria-hidden="true" />}

      <main ref={scrollRef} className="relative flex-1 min-h-0 overflow-y-auto pt-3">
        {mode === 'reading' && (
          <ReadingPages
            subView={subView}
            searchQuery={searchQuery}
            pageToolsOn={pageToolsOn}
            onOpen={setSubView}
            onTogglePageTools={(on) => void togglePageTools(on)}
          />
        )}
        {mode === 'exam' && (
          <ExamView
            activeSection={subView === HOME_VIEW ? HOME_VIEW : resolveExamSection(subView)}
            onSelectSection={openExamSection}
            externalSearchQuery={searchQuery}
          />
        )}
        {mode === 'interview' && (
          <InterviewPages subView={subView} searchQuery={searchQuery} onOpen={setSubView} />
        )}
      </main>

      <SettingsDialog isOpen={showSettings} onClose={() => setShowSettings(false)} />
      <AuthModal isOpen={showAccount} onClose={() => setShowAccount(false)} />
    </div>
  );
};
