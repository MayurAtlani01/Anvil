import React, { Suspense, lazy, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Page } from '@/panel/ui';
import { resolveWebsiteUrl } from '@/config/endpoints';
import { getAPIConfig } from '@/services/api/apiClient';
import { useExamStore } from '@/store/useExamStore';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { ExamSectionId, HOME_VIEW, resolveExamSection } from '@/store/useModeStore';
import { ExamHome } from './ExamHome';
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
  })),
);

interface ExamViewProps {
  activeSection: ExamSectionId | typeof HOME_VIEW;
  onSelectSection: (section: ExamSectionId | typeof HOME_VIEW) => void;
  externalSearchQuery: string;
}

const TITLES: Record<ExamSectionId, [string, string]> = {
  syllabus: ['What is', 'left?'],
  formulas: ['Your', 'formulas.'],
  timer: ['Hammer', 'down.'],
  pyqs: ['Question', 'bank.'],
  patterns: ['What', 'repeats?'],
  revision: ['Revision', 'notes.'],
  quizzes: ['Quiz', 'yourself.'],
};

export const ExamView: React.FC<ExamViewProps> = ({
  activeSection,
  onSelectSection,
  externalSearchQuery,
}) => {
  const {
    syllabusSubjects,
    pendingCapture,
    searchQuery,
    loadExamData,
    loadSyllabus,
    syncPomodoro,
    consumePendingCapture,
    redirectCaptureToRevisionNote,
    clearPendingCapture,
    setSearchQuery,
  } = useExamStore();
  const loadBookmarks = useBookmarksStore((s) => s.loadBookmarks);

  useEffect(() => {
    loadExamData();
    loadSyllabus();
    loadBookmarks();
    syncPomodoro();
    consumePendingCapture();
  }, [loadExamData, loadSyllabus, loadBookmarks, syncPomodoro, consumePendingCapture]);

  // Keep primary navigation synchronized when webpage selection actions trigger
  useEffect(() => {
    if (!pendingCapture) return;
    const targetSection = resolveExamSection(pendingCapture.action);
    if (targetSection !== activeSection) {
      onSelectSection(targetSection);
    }
  }, [pendingCapture, activeSection, onSelectSection]);

  // Sync with the panel's shared search box
  useEffect(() => {
    if (externalSearchQuery !== searchQuery) {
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
            k !== 'anvil_exam_pending_capture',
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
  const studioParams = new URLSearchParams({
    section: activeSection === 'patterns' ? 'pyq-explorer' : 'studio',
  });
  if (syllabusSubjects[0]?.name) studioParams.set('subject', syllabusSubjects[0].name);
  const studioUrl = `${websiteUrl}/studio?${studioParams.toString()}`;

  if (activeSection === HOME_VIEW) return <ExamHome onOpen={onSelectSection} studioUrl={studioUrl} />;

  const [title, accent] = TITLES[activeSection];

  return (
    <Page
      title={title}
      accent={accent}
      onBack={() => onSelectSection(HOME_VIEW)}
      action={
        activeSection === 'patterns' && (
          <a
            href={studioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-sm font-bold text-soft hover:text-ink"
          >
            Open on Website
            <ExternalLink className="w-4 h-4" />
          </a>
        )
      }
    >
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
        />
      )}

      {activeSection === 'patterns' && (
        <Suspense fallback={<p className="py-10 text-center text-sm text-soft">Loading...</p>}>
          <PyqPatternExplorer searchQuery={searchQuery} />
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
        />
      )}
    </Page>
  );
};
