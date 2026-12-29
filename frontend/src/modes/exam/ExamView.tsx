import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  BookMarked,
  ExternalLink,
  FileCheck,
  FileText,
  Layers,
  Sigma,
  Sparkles,
  Timer,
} from 'lucide-react';
import { resolveWebsiteUrl } from '@/config/endpoints';
import { getAPIConfig } from '@/services/api/apiClient';
import { useExamStore } from '@/store/useExamStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { ExamSectionId, resolveExamSection } from '@/store/useModeStore';
import { SyllabusTracker } from './syllabus/SyllabusTracker';
import { FormulaSheet } from './formulas/FormulaSheet';
import { PomodoroTimer } from './timer/PomodoroTimer';
import { QuestionBankView } from './questions/QuestionBankView';
import { RevisionNotesView } from './notes/RevisionNotesView';
import { QuizzesView } from './quiz/QuizzesView';
import './exam.css';

const PyqPatternExplorer = lazy(() =>
  import('./pyq-explorer/PyqPatternExplorer').then((mod) => ({
    default: mod.PyqPatternExplorer,
  }))
);

interface ExamViewProps {
  activeSection: ExamSectionId;
  onSelectSection: (section: ExamSectionId) => void;
  externalSearchQuery?: string;
  isDark?: boolean;
  accentColor?: string;
}

const SECTION_META: Record<
  ExamSectionId,
  {
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  }
> = {
  syllabus: {
    title: 'Syllabus Tracker',
    subtitle: 'Subjects, chapters & progress',
    icon: BookMarked,
  },
  formulas: {
    title: 'Formula Repository',
    subtitle: 'Expressions, variables & recall',
    icon: Sigma,
  },
  timer: {
    title: 'Pomodoro Timer',
    subtitle: 'Focused study sessions',
    icon: Timer,
  },
  pyqs: {
    title: 'Question Bank & PYQs',
    subtitle: 'Saved questions & curated PYQs',
    icon: FileText,
  },
  patterns: {
    title: 'PYQ Pattern Explorer',
    subtitle: 'Multi-PDF frequency, marks & trend analysis',
    icon: Layers,
  },
  revision: {
    title: 'Revision Notes',
    subtitle: 'Structured AI & personal summaries',
    icon: FileCheck,
  },
  quizzes: {
    title: 'Practice Quizzes',
    subtitle: 'AI quiz builder & attempt history',
    icon: Sparkles,
  },
};

function getContrastTextColor(hex: string): string {
  try {
    const cleanHex = hex.replace('#', '');
    const r = parseInt(cleanHex.substring(0, 2), 16) || 0;
    const g = parseInt(cleanHex.substring(2, 4), 16) || 0;
    const b = parseInt(cleanHex.substring(4, 6), 16) || 0;
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 160 ? '#0D0F10' : '#FFFFFF';
  } catch {
    return '#FFFFFF';
  }
}

export const ExamView: React.FC<ExamViewProps> = ({
  activeSection,
  onSelectSection,
  externalSearchQuery,
  isDark: isDarkProp,
  accentColor: accentColorProp,
}) => {
  const {
    allPyqs,
    allFormulas,
    allRevisionNotes,
    syllabusSubjects,
    questionBank,
    quizzes,
    pendingCapture,
    searchQuery,
    pomodoroState,
    loadExamData,
    syncPomodoro,
    consumePendingCapture,
    redirectCaptureToRevisionNote,
    clearPendingCapture,
    setSearchQuery,
  } = useExamStore();

  const themeStore = useThemeStore();
  const loadBookmarks = useBookmarksStore((s) => s.loadBookmarks);

  const isDark = isDarkProp !== undefined ? isDarkProp : themeStore.theme === 'dark';
  const accentColor = accentColorProp || themeStore.accentColor;
  const contrastText = getContrastTextColor(accentColor);

  useEffect(() => {
    loadExamData();
    loadBookmarks();
    syncPomodoro();
    consumePendingCapture();
  }, [loadExamData, loadBookmarks, syncPomodoro, consumePendingCapture]);

  // Keep primary navigation synchronized when webpage selection actions trigger
  useEffect(() => {
    if (!pendingCapture) return;
    const targetSection = resolveExamSection(pendingCapture.action);
    if (targetSection !== activeSection) {
      onSelectSection(targetSection);
    }
  }, [pendingCapture, activeSection, onSelectSection]);

  // Sync with SidePanelShell's shared Ctrl+K search bar when provided
  useEffect(() => {
    if (externalSearchQuery !== undefined && externalSearchQuery !== searchQuery) {
      setSearchQuery(externalSearchQuery);
    }
  }, [externalSearchQuery, searchQuery, setSearchQuery]);

  // Real-time sync strictly for Exam Mode storage keys
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
      return;
    }
    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      const keys = Object.keys(changes);
      if (keys.includes('anvil_exam_pending_capture') && changes.anvil_exam_pending_capture?.newValue) {
        consumePendingCapture();
      }
      if (keys.some((k) => k === 'anvil_exam_pomodoro_state' || k === 'anvil_exam_pomodoro_sessions')) {
        syncPomodoro();
      }
      if (
        keys.some(
          (k) =>
            k.startsWith('anvil_exam_') &&
            !k.startsWith('anvil_exam_pomodoro_') &&
            k !== 'anvil_exam_pending_capture'
        )
      ) {
        loadExamData();
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, [loadExamData, syncPomodoro, consumePendingCapture]);

  // The Studio is a section of the ANVIL website and uses the same ANVIL ID.
  const [websiteUrl, setWebsiteUrl] = useState(() => resolveWebsiteUrl());
  useEffect(() => {
    getAPIConfig().then((config) => setWebsiteUrl(resolveWebsiteUrl(config)));
  }, []);
  const studioParams = new URLSearchParams({ section: activeSection === 'patterns' ? 'pyq-explorer' : 'studio' });
  if (syllabusSubjects[0]?.name) studioParams.set('subject', syllabusSubjects[0].name);
  const studioUrl = `${websiteUrl}/studio?${studioParams.toString()}`;

  const meta = SECTION_META[activeSection];
  const HeaderIcon = meta.icon;

  const sectionCountLabel: string | null = (() => {
    if (activeSection === 'syllabus') return `${syllabusSubjects.length} subjects`;
    if (activeSection === 'formulas') return `${allFormulas.length} items`;
    if (activeSection === 'pyqs') return `${questionBank.length + allPyqs.length} items`;
    if (activeSection === 'revision') return `${allRevisionNotes.length} notes`;
    if (activeSection === 'quizzes') return `${quizzes.length} quizzes`;
    if (activeSection === 'timer') return pomodoroState.status === 'running' ? 'Running' : null;
    return null;
  })();

  return (
    <div
      className={`rounded-xl border p-3 flex flex-col flex-1 min-w-0 overflow-hidden ${
        isDark ? 'bg-[#141619] border-[#24272C]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
      }`}
    >
      {/* Focused Single-Section Heading (No secondary tab bar) */}
      <div
        className={`flex items-center justify-between gap-2 pb-2 mb-2 border-b shrink-0 ${
          isDark ? 'border-[#24272C]' : 'border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-6 h-6 rounded-lg flex items-center justify-center border shrink-0"
            style={{
              backgroundColor: `${accentColor}16`,
              borderColor: `${accentColor}35`,
              color: accentColor,
            }}
          >
            <HeaderIcon className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className={`text-xs font-bold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
              {meta.title}
            </h2>
            <p className={`text-[10px] truncate ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
              {meta.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {sectionCountLabel && (
            <span
              className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border shrink-0"
              style={{
                backgroundColor: `${accentColor}14`,
                borderColor: `${accentColor}30`,
                color: accentColor,
              }}
            >
              {sectionCountLabel}
            </span>
          )}
          <a
            href={studioUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Open AI Exam Studio on the ANVIL website"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold transition-colors ${
              isDark
                ? 'bg-[#1A1D22] border-[#2C3038] text-[#D1D5DB] hover:text-white hover:border-[#34D399]/50'
                : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#374151] hover:text-black'
            }`}
          >
            <ExternalLink className="w-3 h-3" />
            <span>Exam Studio</span>
          </a>
        </div>
      </div>

      {/* Standalone Search Input only when not driven by SidePanelShell */}
      {externalSearchQuery === undefined && activeSection !== 'timer' && (
        <div className="mb-2.5 shrink-0">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${meta.title.toLowerCase()}...`}
            className={`w-full px-3 py-1.5 rounded-lg border text-xs focus:outline-none ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                : 'bg-white border-[#E5E7EB] text-[#111827] placeholder:text-[#9CA3AF]'
            }`}
          />
        </div>
      )}

      {/* Strictly Conditional Section Workspace — Renders ONLY Selected Section */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
        {activeSection === 'syllabus' && (
          <SyllabusTracker
            prefillCapture={
              pendingCapture?.action === 'exam_add_syllabus'
                ? {
                    text: pendingCapture.text,
                    url: pendingCapture.url,
                    title: pendingCapture.title,
                  }
                : null
            }
            onConsumePrefill={clearPendingCapture}
            searchQuery={searchQuery}
            isDark={isDark}
            accentColor={accentColor}
            contrastText={contrastText}
          />
        )}

        {activeSection === 'formulas' && (
          <FormulaSheet
            prefillCapture={
              pendingCapture?.action === 'exam_add_formula'
                ? {
                    text: pendingCapture.text,
                    url: pendingCapture.url,
                    title: pendingCapture.title,
                  }
                : null
            }
            onConsumePrefill={clearPendingCapture}
            onFallbackToNote={(capture) => {
              redirectCaptureToRevisionNote(capture);
            }}
            isDark={isDark}
            accentColor={accentColor}
            contrastText={contrastText}
          />
        )}

        {activeSection === 'timer' && (
          <PomodoroTimer
            prefillCapture={
              pendingCapture?.action === 'exam_study_pomodoro'
                ? {
                    text: pendingCapture.text,
                    url: pendingCapture.url,
                    title: pendingCapture.title,
                  }
                : null
            }
            onConsumePrefill={clearPendingCapture}
            isDark={isDark}
            accentColor={accentColor}
            contrastText={contrastText}
          />
        )}

        {activeSection === 'pyqs' && (
          <QuestionBankView
            prefillCapture={
              pendingCapture?.action === 'exam_save_question'
                ? {
                    text: pendingCapture.text,
                    url: pendingCapture.url,
                    title: pendingCapture.title,
                  }
                : null
            }
            onConsumePrefill={clearPendingCapture}
            isDark={isDark}
            accentColor={accentColor}
            contrastText={contrastText}
          />
        )}

        {activeSection === 'patterns' && (
          <Suspense
            fallback={
              <div
                className={`p-4 rounded-xl border text-center text-xs ${
                  isDark
                    ? 'bg-[#111315] border-[#292C30] text-[#A7A9AD]'
                    : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#6B7280]'
                }`}
              >
                Loading PYQ Pattern Explorer...
              </div>
            }
          >
            <PyqPatternExplorer
              searchQuery={searchQuery}
              isDark={isDark}
              accentColor={accentColor}
              contrastText={contrastText}
            />
          </Suspense>
        )}

        {activeSection === 'revision' && (
          <RevisionNotesView
            prefillCapture={
              pendingCapture?.action === 'exam_revision_note'
                ? {
                    text: pendingCapture.text,
                    url: pendingCapture.url,
                    title: pendingCapture.title,
                  }
                : null
            }
            onConsumePrefill={clearPendingCapture}
            isDark={isDark}
            accentColor={accentColor}
            contrastText={contrastText}
          />
        )}

        {activeSection === 'quizzes' && (
          <QuizzesView
            prefillCapture={
              pendingCapture?.action === 'exam_quiz'
                ? {
                    text: pendingCapture.text,
                    url: pendingCapture.url,
                    title: pendingCapture.title,
                  }
                : null
            }
            onConsumePrefill={clearPendingCapture}
            isDark={isDark}
            accentColor={accentColor}
            contrastText={contrastText}
          />
        )}
      </div>
    </div>
  );
};
