import React, { useState, useEffect } from 'react';
import {
  Calculator,
  FileCheck,
  FileText,
  GraduationCap,
  Copy,
  Check,
  Sparkles,
  Bookmark,
} from 'lucide-react';
import { useExamStore } from '@/store/useExamStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useToastStore } from '@/store/useToastStore';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { QuestionCard } from '@/components/QuestionCard';
import { DifficultySelector } from '@/components/DifficultySelector';
import { Search as SearchInput } from '@/components/Search';
import { BookmarkButton } from '@/components/BookmarkButton';
import { SyllabusTracker } from './syllabus/SyllabusTracker';
import { FormulaSheet } from './formulas/FormulaSheet';
import { PomodoroTimer } from './timer/PomodoroTimer';
import { QuestionBankView } from './questions/QuestionBankView';
import { RevisionNotesView } from './notes/RevisionNotesView';
import { QuizzesView } from './quiz/QuizzesView';
import { Formula } from '@/types';
import './exam.css';

interface ExamViewProps {
  externalSearchQuery?: string;
  isDark?: boolean;
  accentColor?: string;
}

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
  externalSearchQuery,
  isDark: isDarkProp,
  accentColor: accentColorProp,
}) => {
  const {
    pyqs,
    formulas,
    revisionNotes,
    syllabusSubjects,
    questionBank,
    quizzes,
    pendingCapture,
    subjects,
    selectedSubject,
    selectedDifficulty,
    searchQuery,
    pomodoroState,
    loadExamData,
    syncPomodoro,
    consumePendingCapture,
    redirectCaptureToRevisionNote,
    clearPendingCapture,
    setSelectedSubject,
    setSelectedDifficulty,
    setSearchQuery,
    solvePYQ,
  } = useExamStore();

  const themeStore = useThemeStore();
  const { addToast } = useToastStore();
  const loadBookmarks = useBookmarksStore((s) => s.loadBookmarks);

  const isDark = isDarkProp !== undefined ? isDarkProp : themeStore.theme === 'dark';
  const accentColor = accentColorProp || themeStore.accentColor;
  const contrastText = getContrastTextColor(accentColor);

  const [activeTab, setActiveTab] = useState<'all' | 'syllabus' | 'timer' | 'pyqs' | 'quizzes' | 'formulas' | 'revision'>('all');
  const [copiedFormulaId, setCopiedFormulaId] = useState<string | null>(null);

  useEffect(() => {
    loadExamData();
    loadBookmarks();
    syncPomodoro();
    consumePendingCapture();
  }, [loadExamData, loadBookmarks, syncPomodoro, consumePendingCapture]);

  useEffect(() => {
    if (!pendingCapture) return;
    if (pendingCapture.action === 'exam_add_formula') {
      setActiveTab('formulas');
    } else if (pendingCapture.action === 'exam_save_question') {
      setActiveTab('pyqs');
    } else if (pendingCapture.action === 'exam_revision_note') {
      setActiveTab('revision');
    } else if (pendingCapture.action === 'exam_quiz') {
      setActiveTab('quizzes');
    } else if (pendingCapture.action === 'exam_add_syllabus') {
      setActiveTab('syllabus');
    } else if (pendingCapture.action === 'exam_study_pomodoro') {
      setActiveTab('timer');
    }
  }, [pendingCapture]);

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

  const handleCopyFormula = (formula: Formula) => {
    navigator.clipboard.writeText(formula.formula);
    setCopiedFormulaId(formula.id);
    setTimeout(() => setCopiedFormulaId(null), 2000);
    addToast({
      type: 'success',
      message: `Copied ${formula.name} formula to clipboard!`,
    });
  };

  const totalCount =
    pyqs.length + questionBank.length + quizzes.length + formulas.length + revisionNotes.length;

  return (
    <div
      className={`rounded-2xl border p-3.5 flex flex-col flex-1 overflow-y-auto ${
        isDark ? 'bg-[#17191C] border-[#292C30]' : 'bg-[#FFFFFF] border-[#E5E7EB] shadow-xs'
      }`}
    >
      {/* Standalone Search Input only when not driven by SidePanelShell */}
      {externalSearchQuery === undefined && (
        <div className="mb-3">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search questions, formulas, topics..."
          />
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div
        className={`flex items-center justify-between pb-2 mb-3 border-b ${
          isDark ? 'border-[#292C30]' : 'border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {[
            { id: 'all', label: `All (${totalCount})` },
            { id: 'syllabus', label: `Syllabus (${syllabusSubjects.length})` },
            { id: 'timer', label: pomodoroState.status === 'running' ? 'Timer •' : 'Timer' },
            { id: 'pyqs', label: `Questions (${questionBank.length + pyqs.length})` },
            { id: 'quizzes', label: `Quizzes (${quizzes.length})` },
            { id: 'formulas', label: `Formulas (${formulas.length})` },
            { id: 'revision', label: `Revision (${revisionNotes.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() =>
                setActiveTab(
                  t.id as 'all' | 'syllabus' | 'timer' | 'pyqs' | 'quizzes' | 'formulas' | 'revision'
                )
              }
              style={
                activeTab === t.id
                  ? {
                      backgroundColor: `${accentColor}18`,
                      color: accentColor,
                      borderColor: `${accentColor}40`,
                    }
                  : undefined
              }
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === t.id
                  ? 'border shadow-xs'
                  : isDark
                  ? 'text-[#A7A9AD] hover:text-[#F5F5F4] hover:bg-[#111315]'
                  : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Subject & Difficulty Filters */}
      {activeTab === 'all' && (subjects.length > 0 || pyqs.length > 0) && (
        <div className="flex items-center justify-between gap-2 mb-2.5">
          {subjects.length > 0 ? (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
              <button
                type="button"
                onClick={() => setSelectedSubject('all')}
                style={
                  selectedSubject === 'all'
                    ? { backgroundColor: accentColor, color: contrastText }
                    : undefined
                }
                className={`px-2 py-0.5 text-[10px] font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  selectedSubject === 'all'
                    ? ''
                    : isDark
                    ? 'bg-[#111315] text-[#A7A9AD] border border-[#292C30]'
                    : 'bg-[#F3F4F6] text-[#4B5563] border border-[#E5E7EB]'
                }`}
              >
                All Subjects
              </button>
              {subjects.map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setSelectedSubject(sub)}
                  style={
                    selectedSubject === sub
                      ? { backgroundColor: accentColor, color: contrastText }
                      : undefined
                  }
                  className={`px-2 py-0.5 text-[10px] font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                    selectedSubject === sub
                      ? ''
                      : isDark
                      ? 'bg-[#111315] text-[#A7A9AD] border border-[#292C30]'
                      : 'bg-[#F3F4F6] text-[#4B5563] border border-[#E5E7EB]'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>
          ) : (
            <div />
          )}

          <DifficultySelector
            value={selectedDifficulty}
            onChange={setSelectedDifficulty}
            size="sm"
          />
        </div>
      )}

      {/* Workspace Body */}
      <div className="space-y-2.5 overflow-y-auto flex-1">
        {/* POMODORO STUDY TIMER */}
        {activeTab === 'timer' && (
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

        {/* SYLLABUS TRACKER */}
        {activeTab === 'syllabus' && (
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

        {activeTab === 'all' && totalCount === 0 && (
          <div
            className={`p-5 rounded-2xl border text-center space-y-2.5 my-2 ${
              isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
            }`}
          >
            <div
              className="w-10 h-10 rounded-xl mx-auto flex items-center justify-center border"
              style={{
                backgroundColor: `${accentColor}18`,
                borderColor: `${accentColor}35`,
                color: accentColor,
              }}
            >
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
              No Exam Resources Stored Yet
            </div>
            <p
              className={`text-[11px] max-w-[260px] mx-auto leading-relaxed ${
                isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'
              }`}
            >
              Use the <span className="font-semibold" style={{ color: accentColor }}>Syllabus</span>,{' '}
              <span className="font-semibold" style={{ color: accentColor }}>Questions</span>,{' '}
              <span className="font-semibold" style={{ color: accentColor }}>Quizzes</span>,{' '}
              <span className="font-semibold" style={{ color: accentColor }}>Formulas</span>, or{' '}
              <span className="font-semibold" style={{ color: accentColor }}>Revision</span> tabs
              above, or select text on any webpage.
            </p>
          </div>
        )}

        {/* SELECTED TEXT TO QUIZ */}
        {activeTab === 'quizzes' && (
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

        {/* UNIVERSAL FORMULA SHEET */}
        {activeTab === 'formulas' && (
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

        {/* FORMULAS (Overview inside 'all' tab) */}
        {activeTab === 'all' && (
          <div className="space-y-2">
            {formulas.map((f) => (
                <div
                  key={f.id}
                  className={`p-3 rounded-xl border transition-colors space-y-2 ${
                    isDark
                      ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
                      : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                        {f.name}
                      </span>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span
                          className="text-[9px] px-1.5 py-0.5 rounded font-semibold border"
                          style={{
                            backgroundColor: `${accentColor}18`,
                            borderColor: `${accentColor}35`,
                            color: accentColor,
                          }}
                        >
                          {f.subject} • {f.topic}
                        </span>
                        {f.isLibrary && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded font-medium border ${
                              isDark
                                ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                                : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
                            }`}
                          >
                            Library
                          </span>
                        )}
                      </div>
                    </div>

                    <BookmarkButton
                      contentId={f.id}
                      url={`anvil://exam/formula/${f.id}`}
                      title={f.name}
                      snippet={f.formula}
                      contentType="formula"
                      tags={[f.subject, f.topic, 'exam']}
                    />
                  </div>

                  {/* Formula Math Box */}
                  <div
                    className={`p-2.5 rounded-lg font-mono text-xs border flex items-center justify-between ${
                      isDark ? 'bg-[#0D0F10] border-[#202327]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                    }`}
                    style={{ color: accentColor }}
                  >
                    <span className="truncate pr-2">{f.formula}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyFormula(f)}
                      title="Copy formula"
                      className="p-1 cursor-pointer hover:opacity-80 shrink-0"
                      style={{ color: accentColor }}
                    >
                      {copiedFormulaId === f.id ? (
                        <Check className="w-3 h-3 text-[#34D399]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </div>

                  <p className={`text-[11px] leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                    {f.explanation}
                  </p>

                  {f.example && (
                    <div className="pt-1">
                      <span className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                        Ex: {f.example}
                      </span>
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}

        {/* PERSONAL QUESTION BANK & CURATED PYQS */}
        {activeTab === 'pyqs' && (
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

        {/* PYQS (Overview inside 'all' tab) */}
        {activeTab === 'all' && (
          <div className="space-y-2">
            {pyqs.map((q) => (
              <QuestionCard
                key={q.id}
                question={q}
                onSolve={() => solvePYQ(q.id)}
              />
            ))}
          </div>
        )}

        {/* REVISION NOTES */}
        {activeTab === 'revision' && (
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

        {/* PERSONAL QUESTION BANK & QUIZZES (Overview inside 'all' tab) */}
        {activeTab === 'all' && questionBank.length > 0 && (
          <div className="space-y-2">
            {questionBank
              .filter((q) => {
                if (
                  selectedSubject !== 'all' &&
                  (q.subjectName || '').toLowerCase().trim() !== selectedSubject.toLowerCase().trim()
                ) {
                  return false;
                }
                if (selectedDifficulty !== 'all' && q.difficulty !== selectedDifficulty) {
                  return false;
                }
                if (searchQuery.trim()) {
                  const s = searchQuery.toLowerCase().trim();
                  return (
                    q.questionText.toLowerCase().includes(s) ||
                    (q.subjectName || '').toLowerCase().includes(s) ||
                    (q.topic || '').toLowerCase().includes(s) ||
                    q.tags.some((t) => t.toLowerCase().includes(s))
                  );
                }
                return true;
              })
              .map((q) => (
                <div
                  key={q.id}
                  onClick={() => setActiveTab('pyqs')}
                  className={`p-3 rounded-xl border cursor-pointer transition-colors space-y-1.5 ${
                    isDark
                      ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
                      : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[9px] px-1.5 py-0.5 rounded font-semibold border inline-flex items-center gap-1"
                      style={{
                        backgroundColor: `${accentColor}18`,
                        borderColor: `${accentColor}35`,
                        color: accentColor,
                      }}
                    >
                      <Bookmark className="w-2.5 h-2.5" />
                      Question Bank • {q.subjectName || 'General'}
                    </span>
                    <span className="text-[10px] text-[#FBBF24] font-semibold">
                      {'★'.repeat(q.personalRating)}
                    </span>
                  </div>
                  <p className={`text-xs font-medium line-clamp-2 ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                    {q.questionText}
                  </p>
                </div>
              ))}
          </div>
        )}

        {activeTab === 'all' && quizzes.length > 0 && (
          <div className="space-y-2">
            {quizzes
              .filter((qz) => {
                if (
                  selectedSubject !== 'all' &&
                  (qz.subjectName || '').toLowerCase().trim() !== selectedSubject.toLowerCase().trim()
                ) {
                  return false;
                }
                if (selectedDifficulty !== 'all' && qz.difficulty !== selectedDifficulty) {
                  return false;
                }
                if (searchQuery.trim()) {
                  const s = searchQuery.toLowerCase().trim();
                  return (
                    qz.title.toLowerCase().includes(s) ||
                    (qz.subjectName || '').toLowerCase().includes(s)
                  );
                }
                return true;
              })
              .map((qz) => (
                <div
                  key={qz.id}
                  onClick={() => setActiveTab('quizzes')}
                  className={`p-3 rounded-xl border cursor-pointer transition-colors space-y-1.5 ${
                    isDark
                      ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
                      : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[9px] px-1.5 py-0.5 rounded font-semibold border inline-flex items-center gap-1"
                      style={{
                        backgroundColor: `${accentColor}18`,
                        borderColor: `${accentColor}35`,
                        color: accentColor,
                      }}
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      Quiz • {qz.questions.length} Qs
                    </span>
                    <span className={`text-[10px] capitalize ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                      {qz.difficulty}
                    </span>
                  </div>
                  <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                    {qz.title}
                  </div>
                </div>
              ))}
          </div>
        )}

        {/* REVISION NOTES (Overview inside 'all' tab) */}
        {activeTab === 'all' && (
          <div className="space-y-2">
            {revisionNotes.map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-xl border transition-colors space-y-2 ${
                    isDark
                      ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
                      : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                        {n.title}
                      </span>
                      <div className="mt-1">
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#12241C] text-[#34D399] font-medium border border-[#34D399]/25">
                          {n.subject} • {n.topic}
                        </span>
                      </div>
                    </div>

                    <BookmarkButton
                      contentId={n.id}
                      url={`anvil://exam/revision/${n.id}`}
                      title={n.title}
                      snippet={n.summary}
                      contentType="note"
                      tags={[n.subject, n.topic, 'exam']}
                    />
                  </div>

                  <p className={`text-[11px] leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                    {n.summary}
                  </p>

                  {n.keyPoints && n.keyPoints.length > 0 && (
                    <div
                      className={`space-y-1 pl-3 border-l text-[10px] ${
                        isDark ? 'border-[#34D399]/30 text-[#D1D5DB]' : 'border-[#34D399]/40 text-[#374151]'
                      }`}
                    >
                      {n.keyPoints.map((p, idx) => (
                        <div key={idx}>• {p}</div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
