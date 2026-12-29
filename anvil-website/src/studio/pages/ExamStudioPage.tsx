import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Clock, Flag, Pencil, Plus, Printer, Trash2, Upload } from 'lucide-react';
import { FitWord } from '@/home/FitWord';
import {
  Button,
  Chip,
  Field,
  H2,
  IconButton,
  INPUT,
  Modal,
  More,
  Notice,
  Panel,
  Title,
  Working,
} from '@/studio/components/ui';
import { studioApi } from '@/studio/services/studioApi';
import { useStudioStore } from '@/studio/store/useStudioStore';
import {
  type AutosaveStatus,
  buildAnswerDraftPayload,
  computeRemainingSecondsFromDeadline,
  createTimedExamController,
} from '@/studio/utils/timedExamHelpers';
import { runMappingThenEvaluate } from '@/studio/utils/studioReliability';
import type { ExamDifficulty, ExamGenMode, ExamQuestionType, SectionPatternSpec } from '@/studio/types/studio';
import { MathText } from '../components/MathText';

const THEORY_QUESTION_TYPES: Array<{ id: ExamQuestionType; label: string }> = [
  { id: 'short_answer', label: 'Short' },
  { id: 'long_answer', label: 'Long' },
  { id: 'definition', label: 'Define' },
  { id: 'explain', label: 'Explain' },
  { id: 'compare', label: 'Compare' },
  { id: 'descriptive', label: 'Describe' },
];

const LENGTHS = [
  { label: 'Quick', marks: 20, questions: 4, minutes: 30 },
  { label: 'Normal', marks: 40, questions: 6, minutes: 60 },
  { label: 'Full', marks: 80, questions: 10, minutes: 180 },
];

function formatSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExamStudioPage: React.FC = () => {
  const {
    capabilities,
    authUser,
    subjects,
    resources,
    exams,
    attempts,
    studioStep,
    activeExamId,
    activeAttemptId,
    bridgeSubjectHint,
    setStudioStep,
    setActiveNav,
    newPaper,
    openPaper,
    upsertExam,
    upsertAttempt,
    refreshAll,
  } = useStudioStore();

  const activeExam = useMemo(
    () => exams.find((e) => e.id === activeExamId) || null,
    [exams, activeExamId]
  );
  const activeAttempt = useMemo(
    () => attempts.find((a) => a.id === activeAttemptId) || null,
    [attempts, activeAttemptId]
  );

  // Step 1: Configuration state
  const [subjectId, setSubjectId] = useState<string>('');
  const [customSubjectName, setCustomSubjectName] = useState<string>(bridgeSubjectHint || '');
  const [selectedResourceIds, setSelectedResourceIds] = useState<string[]>([]);
  const [genMode, setGenMode] = useState<ExamGenMode>('custom_practice');
  const [totalMarks, setTotalMarks] = useState<number>(40);
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [difficulty, setDifficulty] = useState<ExamDifficulty>('mixed');
  const [questionCount, setQuestionCount] = useState<number>(6);
  const [selectedTypes, setSelectedTypes] = useState<ExamQuestionType[]>([
    'short_answer',
    'long_answer',
    'explain',
    'compare',
  ]);
  const [focusTopicsInput, setFocusTopicsInput] = useState<string>('');
  const [includePyqInspired, setIncludePyqInspired] = useState<boolean>(true);
  const [sections, setSections] = useState<SectionPatternSpec[]>([
    { name: 'Section A', questionCount: 4, marksPerQuestion: 5, questionType: 'short_answer' },
    { name: 'Section B', questionCount: 2, marksPerQuestion: 10, questionType: 'long_answer' },
  ]);
  const [generating, setGenerating] = useState(false);

  // Step 2: Inline edit modal for generated paper
  const [editingQId, setEditingQId] = useState<string | null>(null);
  const [editQText, setEditQText] = useState('');
  const [editQMarks, setEditQMarks] = useState<number>(5);

  // Step 3: Timed exam runner state
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, { text: string; review: boolean }>>({});
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [savingDraft, setSavingDraft] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>({ status: 'idle' });
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submittingAttempt, setSubmittingAttempt] = useState(false);
  const draftAnswersRef = useRef<Record<string, { text: string; review: boolean }>>({});
  const timedControllerRef = useRef<ReturnType<typeof createTimedExamController> | null>(null);
  const evaluateAttemptFnRef = useRef<(targetAttemptId?: string) => Promise<void>>(async () => {});

  // Step 4: Handwritten upload + mapping review
  const [handwrittenFile, setHandwrittenFile] = useState<File | null>(null);
  const [uploadingHandwritten, setUploadingHandwritten] = useState(false);
  const [mappingDraft, setMappingDraft] = useState<
    Record<string, { questionId: string; text: string }>
  >({});
  const [savingMappings, setSavingMappings] = useState(false);
  const [evaluating, setEvaluating] = useState(false);

  // Step 5: Challenge / manual review state
  const [overrideTargetId, setOverrideTargetId] = useState<string | null>(null);
  const [overrideMarks, setOverrideMarks] = useState<string>('');
  const [overrideNote, setOverrideNote] = useState<string>('');

  const [actionError, setActionError] = useState<string | null>(null);

  // Sync subject filter hint
  useEffect(() => {
    if (bridgeSubjectHint && !subjectId && subjects.length > 0) {
      const match = subjects.find((s) =>
        s.name.toLowerCase().includes(bridgeSubjectHint.toLowerCase())
      );
      if (match) setSubjectId(match.id);
    }
  }, [bridgeSubjectHint, subjects, subjectId]);

  const subjectResources = useMemo(
    () => (subjectId ? resources.filter((r) => r.subjectId === subjectId) : resources),
    [resources, subjectId]
  );

  // Sync attempt answers & countdown timer when entering timed exam step
  useEffect(() => {
    if (!activeAttempt || !activeExam) return;
    const initialDraft: Record<string, { text: string; review: boolean }> = {};
    for (const ans of activeAttempt.answers) {
      if (ans.questionId) {
        initialDraft[ans.questionId] = {
          text: ans.typedAnswer || '',
          review: ans.isMarkedForReview,
        };
      }
    }
    setDraftAnswers(initialDraft);

    const mapDraft: Record<string, { questionId: string; text: string }> = {};
    for (const ans of activeAttempt.answers) {
      mapDraft[ans.id] = {
        questionId: ans.questionId || '',
        text: ans.ocrExtractedText || '',
      };
    }
    setMappingDraft(mapDraft);

    const deadlineCalc = computeRemainingSecondsFromDeadline({
      deadlineAt: activeAttempt.deadlineAt,
      durationMinutes: activeExam.durationMinutes,
      timeSpentSeconds: activeAttempt.timeSpentSeconds || 0,
    });
    setRemainingSeconds(deadlineCalc.seconds);
    setAutosaveStatus({ status: 'idle' });
  }, [activeAttempt?.id, activeExam?.id]);

  // Keep latest draft answers synced into ref & active controller without restarting timers
  useEffect(() => {
    draftAnswersRef.current = draftAnswers;
    timedControllerRef.current?.updateDrafts(draftAnswers);
  }, [draftAnswers]);

  // Keep latest server version / deadline synced into active controller
  useEffect(() => {
    if (!activeAttempt) return;
    timedControllerRef.current?.syncAttemptMeta({
      version: activeAttempt.version,
      deadlineAt: activeAttempt.deadlineAt,
    });
  }, [activeAttempt?.version, activeAttempt?.deadlineAt]);

  // Manage independent 1s deadline countdown and 15s autosave intervals
  useEffect(() => {
    if (
      studioStep !== 'exam' ||
      !activeAttempt ||
      activeAttempt.status !== 'in_progress' ||
      !activeExam
    ) {
      timedControllerRef.current?.dispose();
      timedControllerRef.current = null;
      return;
    }

    const controller = createTimedExamController({
      attemptId: activeAttempt.id,
      examId: activeExam.id,
      initialVersion: activeAttempt.version ?? 1,
      durationMinutes: activeExam.durationMinutes,
      timeSpentSeconds: activeAttempt.timeSpentSeconds,
      deadlineAt: activeAttempt.deadlineAt,
      questions: activeExam.questions,
      initialDrafts: draftAnswersRef.current,
      autosaveIntervalMs: 15_000,
      onCountdownTick: (secs) => setRemainingSeconds(secs),
      onSaveStatusChange: (nextStatus) => {
        setAutosaveStatus(nextStatus);
        setSavingDraft(nextStatus.status === 'saving');
        if (nextStatus.status === 'error' && nextStatus.error) {
          setActionError(nextStatus.error);
        }
      },
      onSaveDraft: async ({ attemptId, answers, timeSpentSeconds, expectedVersion }) => {
        const updated = await studioApi.saveAttemptAnswers(
          attemptId,
          answers,
          timeSpentSeconds,
          expectedVersion
        );
        upsertAttempt(updated);
        return { version: updated.version ?? expectedVersion + 1 };
      },
      onSubmitAttempt: async ({ attemptId, answers, timeSpentSeconds, autoTriggered }) => {
        setSubmittingAttempt(true);
        setActionError(null);
        try {
          const submitted = await studioApi.submitAttempt(attemptId, answers, timeSpentSeconds);
          upsertAttempt(submitted);
          setConfirmSubmitOpen(false);
          if (autoTriggered) {
            setActionError('Time is up. Your answers were submitted.');
          }
          await evaluateAttemptFnRef.current(submitted.id);
          return submitted;
        } finally {
          setSubmittingAttempt(false);
        }
      },
      onSubmitError: (err) => {
        setActionError(err.message || 'Submission failed.');
      },
    });

    timedControllerRef.current = controller;
    controller.start();

    return () => {
      controller.dispose();
      if (timedControllerRef.current === controller) {
        timedControllerRef.current = null;
      }
    };
  }, [studioStep, activeAttempt?.id, activeAttempt?.status, activeExam?.id]);

  const buildDraftPayload = () =>
    buildAnswerDraftPayload(activeExam?.questions || [], draftAnswersRef.current);

  const handleSaveDraft = async (): Promise<boolean> => {
    if (!activeAttempt || !activeExam || activeAttempt.status !== 'in_progress') return true;
    if (timedControllerRef.current) return timedControllerRef.current.triggerAutosave();
    setSavingDraft(true);
    setAutosaveStatus({ status: 'saving' });
    try {
      const calc = computeRemainingSecondsFromDeadline({
        deadlineAt: activeAttempt.deadlineAt,
        durationMinutes: activeExam.durationMinutes,
        timeSpentSeconds: activeAttempt.timeSpentSeconds,
      });
      const elapsed = Math.max(0, activeExam.durationMinutes * 60 - calc.seconds);
      const updated = await studioApi.saveAttemptAnswers(
        activeAttempt.id,
        buildDraftPayload(),
        elapsed,
        activeAttempt.version
      );
      upsertAttempt(updated);
      setAutosaveStatus({ status: 'saved', savedAt: new Date().toISOString() });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Autosave failed.';
      setAutosaveStatus({ status: 'error', error: msg });
      setActionError(msg);
      return false;
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFinalSubmit = async (autoTriggered = false) => {
    if (!activeAttempt || !activeExam) return;
    if (timedControllerRef.current) {
      await timedControllerRef.current.submitFinal({ autoTriggered });
      return;
    }
    setSubmittingAttempt(true);
    setActionError(null);
    try {
      const calc = computeRemainingSecondsFromDeadline({
        deadlineAt: activeAttempt.deadlineAt,
        durationMinutes: activeExam.durationMinutes,
        timeSpentSeconds: activeAttempt.timeSpentSeconds,
      });
      const elapsed = Math.max(0, activeExam.durationMinutes * 60 - calc.seconds);
      const submitted = await studioApi.submitAttempt(
        activeAttempt.id,
        buildDraftPayload(),
        elapsed
      );
      upsertAttempt(submitted);
      setConfirmSubmitOpen(false);
      if (autoTriggered) {
        setActionError('Time is up. Your answers were submitted.');
      }
      await handleEvaluateAttempt(submitted.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmittingAttempt(false);
    }
  };

  const handleEvaluateAttempt = async (targetAttemptId?: string) => {
    const idToEval = targetAttemptId || activeAttempt?.id;
    if (!idToEval) return;
    setEvaluating(true);
    setActionError(null);
    try {
      const evaluated = await studioApi.evaluateAttempt(idToEval);
      upsertAttempt(evaluated);
      setStudioStep('results');
      void refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not check your answers.');
    } finally {
      setEvaluating(false);
    }
  };
  evaluateAttemptFnRef.current = handleEvaluateAttempt;

  const handleGenerateMock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!focusTopicsInput.trim() && subjectResources.length === 0) {
      setActionError('Type at least one topic, or add a PDF first.');
      return;
    }
    setGenerating(true);
    setActionError(null);

    try {
      const sectionTotal = sections.reduce(
        (acc, s) => acc + s.questionCount * s.marksPerQuestion,
        0
      );
      const sectionQCount = sections.reduce((acc, s) => acc + s.questionCount, 0);
      const topicsList = focusTopicsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const generated = await studioApi.generateExam({
        subjectId: subjectId || undefined,
        subjectName: (!subjectId && customSubjectName.trim()) || undefined,
        // With a subject and no choice, the backend uses all of the subject's PDFs.
        resourceIds: selectedResourceIds,
        mode: genMode,
        totalMarks: genMode === 'university_pattern' ? sectionTotal : totalMarks,
        durationMinutes,
        difficulty,
        questionCount: genMode === 'university_pattern' ? sectionQCount : questionCount,
        questionTypes: selectedTypes.length ? selectedTypes : ['short_answer'],
        focusTopics: topicsList,
        includePyqInspired,
        // The sections are the student's own, never presented as an official pattern.
        confirmCustomScheme: true,
        sectionPattern: genMode === 'university_pattern' ? sections : undefined,
      });
      upsertExam(generated);
      setStudioStep('paper');
      void refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not make the paper.');
    } finally {
      setGenerating(false);
    }
  };

  const handleStartExam = async (mode: 'typed' | 'handwritten_pdf') => {
    if (!activeExam) return;
    setActionError(null);
    try {
      const attempt = await studioApi.startAttempt(activeExam.id, mode);
      upsertAttempt(attempt);
      setCurrentQIndex(0);
      setStudioStep(mode === 'typed' ? 'exam' : 'handwritten');
      void refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not start the exam.');
    }
  };

  const handleUploadHandwritten = async () => {
    if (!activeExam || !handwrittenFile) return;
    setUploadingHandwritten(true);
    setActionError(null);
    try {
      let att = activeAttempt;
      if (!att || att.examId !== activeExam.id) {
        att = await studioApi.startAttempt(activeExam.id, 'handwritten_pdf');
      }
      const updated = await studioApi.uploadHandwrittenAnswerSheet(att.id, handwrittenFile);
      upsertAttempt(updated);
      setHandwrittenFile(null);
      void refreshAll();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not read this PDF.'
      );
    } finally {
      setUploadingHandwritten(false);
    }
  };

  const handleSaveMappings = async (): Promise<boolean> => {
    if (!activeAttempt) return false;
    setSavingMappings(true);
    setActionError(null);
    try {
      const updates = Object.entries(mappingDraft).map(([submittedAnswerId, val]) => ({
        submittedAnswerId,
        questionId: val.questionId || '',
        ocrExtractedText: val.text,
        needsReview: !val.questionId,
      }));
      const updated = await studioApi.updateAnswerMappings(activeAttempt.id, updates);
      upsertAttempt(updated);
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save your changes.');
      return false;
    } finally {
      setSavingMappings(false);
    }
  };

  const canAdjustMarks = authUser?.role === 'instructor' || authUser?.role === 'admin';

  const handleSaveOverride = async (evalId: string) => {
    if (!activeAttempt) return;
    setActionError(null);
    try {
      const parsedMarks =
        canAdjustMarks && overrideMarks.trim() !== '' ? Number(overrideMarks) : undefined;
      const updated = await studioApi.reviewEvaluation(activeAttempt.id, evalId, {
        studentOverrideMarks: parsedMarks,
        studentChallengeNote: overrideNote.trim() || undefined,
      });
      upsertAttempt(updated);
      setOverrideTargetId(null);
      void refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send your request.');
    }
  };

  const patchSection = (idx: number, patch: Partial<SectionPatternSpec>) =>
    setSections((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));

  const handleSaveQuestion = async () => {
    if (!activeExam || !editingQId) return;
    try {
      upsertExam(
        await studioApi.updateExam(activeExam.id, {
          questions: [{ id: editingQId, questionText: editQText, marks: editQMarks }],
        })
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save the question.');
    }
    setEditingQId(null);
  };

  const handleExit = async () => {
    // Stay when the answers could not be saved: leaving would lose them.
    if (await handleSaveDraft()) setActiveNav('dashboard');
  };

  const step = !activeExam ? 'configure' : studioStep === 'results' && !activeAttempt ? 'paper' : studioStep;
  const currentQuestion = activeExam?.questions[currentQIndex] || null;
  const answeredCount = activeExam?.questions.filter((q) => draftAnswers[q.id]?.text?.trim()).length ?? 0;

  if (generating) return <Working lead="Making your" word="PAPER." />;
  if (uploadingHandwritten) return <Working lead="Reading your" word="WRITING." />;
  if (evaluating || submittingAttempt) return <Working lead="Checking your" word="ANSWERS." />;

  return (
    <>
      {actionError && <Notice>{actionError}</Notice>}

      {step === 'configure' && (
        <>
          <Title lead="Make a" word="paper." />
          {capabilities && !capabilities.aiConfigured && <Notice>AI is switched off right now, so papers cannot be made.</Notice>}

          <form onSubmit={handleGenerateMock} className="space-y-6">
            <Panel className="space-y-7">
              <div className="space-y-3">
                <H2>Subject</H2>
                {subjects.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {subjects.map((s) => (
                      <Chip
                        key={s.id}
                        on={s.id === subjectId}
                        onClick={() => {
                          setSubjectId(s.id === subjectId ? '' : s.id);
                          setSelectedResourceIds([]);
                        }}
                      >
                        {s.name}
                      </Chip>
                    ))}
                  </div>
                )}
                {!subjectId && (
                  <input
                    value={customSubjectName}
                    onChange={(e) => setCustomSubjectName(e.target.value)}
                    placeholder={subjects.length ? 'Or type another subject' : 'Operating Systems'}
                    aria-label="Subject"
                    className={INPUT}
                  />
                )}
                {subjectId && (
                  <p className="text-sm text-[#A7A7A7]">
                    {subjectResources.length > 0
                      ? `Made from your ${subjectResources.length} PDF${subjectResources.length === 1 ? '' : 's'}.`
                      : 'No PDFs here yet.'}{' '}
                    <Button look="quiet" onClick={() => setActiveNav('resources')}>
                      Add PDFs
                    </Button>
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <H2>Topics</H2>
                <input
                  value={focusTopicsInput}
                  onChange={(e) => setFocusTopicsInput(e.target.value)}
                  placeholder="Deadlocks, Paging, Scheduling"
                  aria-label="Topics, separated by commas"
                  className={INPUT}
                />
              </div>

              {genMode === 'custom_practice' && (
                <div className="space-y-3">
                  <H2>Length</H2>
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {LENGTHS.map((l) => {
                      const on = l.marks === totalMarks && l.questions === questionCount && l.minutes === durationMinutes;
                      return (
                        <button
                          key={l.label}
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            setTotalMarks(l.marks);
                            setQuestionCount(l.questions);
                            setDurationMinutes(l.minutes);
                          }}
                          className={`rounded-2xl border p-3 sm:p-4 text-left transition cursor-pointer ${
                            on ? 'border-[#FF6B5A] bg-[#FF6B5A]/10' : 'border-[#2A2A2A] bg-[#1D1D1D] hover:border-[#FF6B5A]/60'
                          }`}
                        >
                          <span className={`block font-black tracking-tight text-lg sm:text-2xl ${on ? 'text-[#FF6B5A]' : ''}`}>{l.label}</span>
                          <span className="block text-sm text-[#A7A7A7]">
                            {l.marks} marks
                            <br />
                            {l.minutes} min
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <More label="More options">
                <div className="flex flex-wrap gap-2">
                  <Chip on={genMode === 'custom_practice'} onClick={() => setGenMode('custom_practice')}>
                    Simple paper
                  </Chip>
                  <Chip on={genMode === 'university_pattern'} onClick={() => setGenMode('university_pattern')}>
                    My university’s sections
                  </Chip>
                </div>

                {genMode === 'university_pattern' && (
                  <div className="space-y-3">
                    {sections.map((sec, idx) => (
                      <div key={idx} className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_5rem_5rem_2.5rem] items-end gap-2">
                        <Field label="Section">
                          <input value={sec.name} onChange={(e) => patchSection(idx, { name: e.target.value })} className={INPUT} />
                        </Field>
                        <Field label="Type">
                          <select
                            value={sec.questionType}
                            onChange={(e) => patchSection(idx, { questionType: e.target.value as ExamQuestionType })}
                            className={INPUT}
                          >
                            <option value="short_answer">Short</option>
                            <option value="long_answer">Long</option>
                            <option value="explain">Explain</option>
                            <option value="compare">Compare</option>
                            <option value="numerical">Numerical</option>
                            <option value="programming">Programming</option>
                          </select>
                        </Field>
                        <Field label="Count">
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={sec.questionCount}
                            onChange={(e) => patchSection(idx, { questionCount: Number(e.target.value) || 1 })}
                            className={INPUT}
                          />
                        </Field>
                        <Field label="Marks">
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={sec.marksPerQuestion}
                            onChange={(e) => patchSection(idx, { marksPerQuestion: Number(e.target.value) || 1 })}
                            className={INPUT}
                          />
                        </Field>
                        <IconButton
                          title={`Remove ${sec.name}`}
                          disabled={sections.length === 1}
                          onClick={() => setSections((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="w-4 h-4" />
                        </IconButton>
                      </div>
                    ))}
                    <div className="flex items-center justify-between">
                      <Button
                        look="quiet"
                        onClick={() =>
                          setSections((prev) => [
                            ...prev,
                            {
                              name: `Section ${String.fromCharCode(65 + prev.length)}`,
                              questionCount: 2,
                              marksPerQuestion: 5,
                              questionType: 'short_answer',
                            },
                          ])
                        }
                      >
                        <Plus className="w-4 h-4" /> Add section
                      </Button>
                      <span className="text-sm font-bold">
                        {sections.reduce((acc, s) => acc + s.questionCount * s.marksPerQuestion, 0)} marks
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {genMode === 'custom_practice' && (
                    <>
                      <Field label="Marks">
                        <input
                          type="number"
                          min={5}
                          max={300}
                          value={totalMarks}
                          onChange={(e) => setTotalMarks(Number(e.target.value) || 40)}
                          className={INPUT}
                        />
                      </Field>
                      <Field label="Questions">
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={questionCount}
                          onChange={(e) => setQuestionCount(Number(e.target.value) || 6)}
                          className={INPUT}
                        />
                      </Field>
                    </>
                  )}
                  <Field label="Minutes">
                    <input
                      type="number"
                      min={5}
                      max={360}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                      className={INPUT}
                    />
                  </Field>
                  <Field label="Difficulty">
                    <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as ExamDifficulty)} className={INPUT}>
                      <option value="mixed">Mixed</option>
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                    </select>
                  </Field>
                </div>

                {genMode === 'custom_practice' && (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-[#A7A7A7]">Question types</p>
                    <div className="flex flex-wrap gap-2">
                      {THEORY_QUESTION_TYPES.map((qt) => (
                        <Chip
                          key={qt.id}
                          on={selectedTypes.includes(qt.id)}
                          onClick={() =>
                            setSelectedTypes((prev) =>
                              prev.includes(qt.id) ? prev.filter((t) => t !== qt.id) : [...prev, qt.id]
                            )
                          }
                        >
                          {qt.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                )}

                {subjectResources.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-[#A7A7A7]">Use only these PDFs</p>
                    <div className="max-h-48 overflow-y-auto space-y-1">
                      {subjectResources.map((res) => (
                        <label key={res.id} className="flex items-center gap-3 py-1.5 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedResourceIds.includes(res.id)}
                            onChange={(e) =>
                              setSelectedResourceIds((prev) =>
                                e.target.checked ? [...prev, res.id] : prev.filter((id) => id !== res.id)
                              )
                            }
                            className="w-4 h-4 accent-[#FF6B5A]"
                          />
                          <span className="truncate">{res.filename}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-3 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePyqInspired}
                    onChange={(e) => setIncludePyqInspired(e.target.checked)}
                    className="w-4 h-4 accent-[#FF6B5A]"
                  />
                  Ask in the style of my past papers
                </label>
              </More>
            </Panel>

            <Button type="submit" big className="w-full sm:w-auto">
              Make My Paper <ArrowRight className="w-5 h-5" />
            </Button>
          </form>
        </>
      )}

      {step === 'paper' && activeExam && (
        <>
          <header>
            <h1 className="font-black tracking-[-0.04em] leading-none text-4xl sm:text-6xl">{activeExam.title}</h1>
            <p className="mt-3 text-[#A7A7A7]">
              {activeExam.totalMarks} marks · {activeExam.durationMinutes} min · {activeExam.questions.length} questions
            </p>
          </header>
          <div className="no-print flex flex-wrap items-center gap-3">
            <Button big onClick={() => void handleStartExam('typed')}>
              Start Exam <ArrowRight className="w-5 h-5" />
            </Button>
            <Button look="plain" className="h-14 px-6" onClick={() => void handleStartExam('handwritten_pdf')}>
              <Upload className="w-4 h-4" /> Upload Handwritten Answers
            </Button>
            <IconButton title="Print paper" onClick={() => window.print()}>
              <Printer className="w-5 h-5" />
            </IconButton>
          </div>

          <Panel>
            <ol className="divide-y divide-[#2A2A2A]">
              {activeExam.questions.map((q, idx) => (
                <li key={q.id} className="py-4 first:pt-0 last:pb-0">
                  {q.sectionName && q.sectionName !== activeExam.questions[idx - 1]?.sectionName && (
                    <p className="mb-2 font-extrabold text-[#FF6B5A]">{q.sectionName}</p>
                  )}
                  <div className="flex items-start gap-3">
                    <span className="font-black text-[#FF6B5A]">{q.questionNumber}</span>
                    <div className="flex-1 min-w-0">
                      <p className="leading-relaxed"><MathText text={q.questionText} /></p>
                      {q.sourceProvenance.length > 0 && (
                        <p className="no-print text-sm text-[#737373] mt-1">
                          {q.sourceProvenance.map((s) => `${s.filename}${s.pageNumber ? `, page ${s.pageNumber}` : ''}`).join(' · ')}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 font-bold">{q.marks}</span>
                    <IconButton
                      title={`Edit question ${q.questionNumber}`}
                      className="no-print -mt-2"
                      onClick={() => {
                        setEditingQId(q.id);
                        setEditQText(q.questionText);
                        setEditQMarks(q.marks);
                      }}
                    >
                      <Pencil className="w-4 h-4" />
                    </IconButton>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
          <p className="text-sm text-[#737373]">Practice only. This does not predict your real exam.</p>

          {editingQId && (
            <Modal title="Edit question" onClose={() => setEditingQId(null)}>
              <textarea
                rows={5}
                value={editQText}
                onChange={(e) => setEditQText(e.target.value)}
                aria-label="Question"
                className={`${INPUT} h-auto py-3`}
              />
              <Field label="Marks">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={editQMarks}
                  onChange={(e) => setEditQMarks(Number(e.target.value) || 1)}
                  className={`${INPUT} max-w-28`}
                />
              </Field>
              <div className="flex justify-end gap-2">
                <Button look="plain" onClick={() => setEditingQId(null)}>
                  Cancel
                </Button>
                <Button onClick={() => void handleSaveQuestion()}>Save</Button>
              </div>
            </Modal>
          )}
        </>
      )}

      {step === 'exam' && activeExam && activeAttempt && activeAttempt.status !== 'in_progress' && (
        <div className="py-[10vh] text-center space-y-6">
          <Title lead="Answers" word="saved.">
            They have not been checked yet.
          </Title>
          <div className="flex justify-center gap-3">
            <Button big onClick={() => void handleEvaluateAttempt()}>
              Check My Answers
            </Button>
            <Button look="plain" className="h-14 px-6" onClick={() => setActiveNav('dashboard')}>
              Later
            </Button>
          </div>
        </div>
      )}

      {step === 'exam' && activeExam && activeAttempt?.status === 'in_progress' && (
        <div className="space-y-6">
          <header className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#111111]/95 backdrop-blur-md border-b border-[#222222] flex items-center gap-3 sm:gap-5">
            <span
              role="timer"
              className={`inline-flex items-center gap-2 font-black tracking-tight text-2xl sm:text-3xl tabular-nums ${
                remainingSeconds <= 300 ? 'text-[#FF6B5A] animate-pulse' : ''
              }`}
            >
              <Clock className="w-5 h-5 text-[#FF6B5A]" />
              {formatSeconds(remainingSeconds)}
            </span>
            <span className="flex-1 text-sm text-[#A7A7A7] truncate">
              {autosaveStatus.status === 'saved' && 'Saved'}
              {autosaveStatus.status === 'saving' && 'Saving…'}
              {autosaveStatus.status === 'error' && (
                <>
                  Not saved{' '}
                  {autosaveStatus.conflict && (
                    <Button look="quiet" onClick={() => void refreshAll()}>
                      Reload
                    </Button>
                  )}
                </>
              )}
            </span>
            <Button look="plain" onClick={() => void handleExit()} disabled={savingDraft} className="px-4">
              Save & Exit
            </Button>
            <Button onClick={() => setConfirmSubmitOpen(true)}>Finish</Button>
          </header>

          <nav aria-label="Questions" className="flex flex-wrap gap-2">
            {activeExam.questions.map((q, idx) => {
              const on = currentQIndex === idx;
              const answered = Boolean(draftAnswers[q.id]?.text?.trim());
              const flagged = Boolean(draftAnswers[q.id]?.review);
              return (
                <button
                  key={q.id}
                  type="button"
                  aria-current={on ? 'step' : undefined}
                  aria-label={`Question ${q.questionNumber}${answered ? ', answered' : ''}${flagged ? ', marked' : ''}`}
                  onClick={() => setCurrentQIndex(idx)}
                  className={`relative w-11 h-11 rounded-full border text-sm font-bold transition cursor-pointer ${
                    on
                      ? 'bg-[#FF6B5A] border-[#FF6B5A] text-[#111111]'
                      : answered
                      ? 'border-[#FF6B5A] text-[#FF6B5A]'
                      : 'bg-[#1D1D1D] border-[#2A2A2A] text-[#A7A7A7]'
                  }`}
                >
                  {q.questionNumber}
                  {flagged && <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-amber-400" />}
                </button>
              );
            })}
          </nav>

          {currentQuestion && (
            <div className="space-y-5">
              <div className="flex items-start gap-4">
                <h1 className="flex-1 font-extrabold tracking-tight leading-snug text-2xl sm:text-3xl"><MathText text={currentQuestion.questionText} /></h1>
                <span className="shrink-0 mt-1 text-[#A7A7A7]">{currentQuestion.marks} marks</span>
              </div>
              {!currentQuestion.evaluationSupported && <Notice>{currentQuestion.evaluationSupportNote}</Notice>}
              <textarea
                key={currentQuestion.id}
                rows={12}
                autoFocus
                value={draftAnswers[currentQuestion.id]?.text || ''}
                onChange={(e) =>
                  setDraftAnswers((prev) => ({
                    ...prev,
                    [currentQuestion.id]: { text: e.target.value, review: Boolean(prev[currentQuestion.id]?.review) },
                  }))
                }
                placeholder="Your answer"
                aria-label="Your answer"
                className={`${INPUT} h-auto rounded-3xl p-5 text-base leading-relaxed`}
              />
              <div className="flex items-center gap-2">
                <Button look="plain" disabled={currentQIndex === 0} onClick={() => setCurrentQIndex((i) => i - 1)}>
                  <ChevronLeft className="w-4 h-4" /> Back
                </Button>
                <Button
                  look="plain"
                  aria-pressed={Boolean(draftAnswers[currentQuestion.id]?.review)}
                  className={draftAnswers[currentQuestion.id]?.review ? 'text-amber-400' : ''}
                  onClick={() =>
                    setDraftAnswers((prev) => ({
                      ...prev,
                      [currentQuestion.id]: {
                        text: prev[currentQuestion.id]?.text || '',
                        review: !prev[currentQuestion.id]?.review,
                      },
                    }))
                  }
                >
                  <Flag className="w-4 h-4" /> Mark
                </Button>
                {currentQIndex < activeExam.questions.length - 1 ? (
                  <Button look="plain" className="ml-auto" onClick={() => setCurrentQIndex((i) => i + 1)}>
                    Next <ChevronRight className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button className="ml-auto" onClick={() => setConfirmSubmitOpen(true)}>
                    Finish
                  </Button>
                )}
              </div>
            </div>
          )}

          {confirmSubmitOpen && (
            <Modal title="Finish the exam?" onClose={() => setConfirmSubmitOpen(false)}>
              <p className="text-[#A7A7A7]">
                You answered {answeredCount} of {activeExam.questions.length}. You cannot change your answers after this.
              </p>
              <div className="flex justify-end gap-2">
                <Button look="plain" onClick={() => setConfirmSubmitOpen(false)}>
                  Keep Writing
                </Button>
                <Button onClick={() => void handleFinalSubmit(false)}>Finish & Check</Button>
              </div>
            </Modal>
          )}
        </div>
      )}

      {step === 'handwritten' && activeExam && (
        <>
          {activeAttempt && activeAttempt.answers.length > 0 ? (
            <>
              <Title lead="Did we read it" word="right?">
                Fix anything that is wrong, then get it checked.
              </Title>
              {activeAttempt.overallFeedback && <Notice>{activeAttempt.overallFeedback}</Notice>}
              <ul className="space-y-4">
                {activeAttempt.answers.map((ans) => {
                  const draft = mappingDraft[ans.id] || {
                    questionId: ans.questionId || '',
                    text: ans.ocrExtractedText || ans.typedAnswer || '',
                  };
                  const unsure = ans.needsReview || !draft.questionId || ans.ocrConfidence !== 'high';
                  return (
                    <li key={ans.id}>
                      <Panel className={`space-y-3 ${unsure ? 'border-amber-400/50' : ''}`}>
                        <select
                          aria-label="This answers question"
                          value={draft.questionId}
                          onChange={(e) => setMappingDraft((prev) => ({ ...prev, [ans.id]: { ...draft, questionId: e.target.value } }))}
                          className={`${INPUT} font-semibold`}
                        >
                          <option value="">Which question is this?</option>
                          {activeExam.questions.map((q) => (
                            <option key={q.id} value={q.id}>
                              {q.questionNumber}. {q.questionText.slice(0, 80)}
                            </option>
                          ))}
                        </select>
                        <textarea
                          rows={5}
                          aria-label="What we read"
                          value={draft.text}
                          onChange={(e) => setMappingDraft((prev) => ({ ...prev, [ans.id]: { ...draft, text: e.target.value } }))}
                          className={`${INPUT} h-auto py-3 leading-relaxed`}
                        />
                        <p className="text-sm text-[#A7A7A7]">
                          {ans.sourcePages.length > 0 && `Page ${ans.sourcePages.join(', ')}`}
                          {unsure && <span className="text-amber-300"> Please check this one.</span>}
                        </p>
                      </Panel>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  big
                  disabled={savingMappings}
                  onClick={() => void runMappingThenEvaluate(handleSaveMappings, () => handleEvaluateAttempt(activeAttempt.id))}
                >
                  Check My Answers
                </Button>
                <Button look="plain" className="h-14 px-6" disabled={savingMappings} onClick={() => void handleSaveMappings()}>
                  {savingMappings ? 'Saving…' : 'Save for Later'}
                </Button>
              </div>
            </>
          ) : (
            <Title lead="Written on" word="paper?">
              Scan all pages into one PDF, up to 40 pages.
              {activeAttempt?.deadlineAt &&
                ` Upload it by ${new Date(activeAttempt.deadlineAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`}
            </Title>
          )}

          <Panel className="space-y-4">
            {activeAttempt && activeAttempt.answers.length > 0 && <H2>Upload a different PDF</H2>}
            <label className="block rounded-3xl border-2 border-dashed border-[#3A3A3A] hover:border-[#FF6B5A]/60 focus-within:border-[#FF6B5A] p-8 text-center cursor-pointer transition-colors">
              <Upload className="w-8 h-8 mx-auto mb-3 text-[#FF6B5A]" />
              <span className="block font-extrabold tracking-tight text-xl truncate">
                {handwrittenFile ? handwrittenFile.name : 'Choose your answer sheet'}
              </span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="sr-only"
                onChange={(e) => setHandwrittenFile(e.target.files?.[0] || null)}
              />
            </label>
            {handwrittenFile && <Button onClick={() => void handleUploadHandwritten()}>Read My Answers</Button>}
          </Panel>
        </>
      )}

      {step === 'results' && activeExam && activeAttempt && (
        <>
          <header className="text-center">
            <p className="font-extrabold tracking-[-0.045em] text-2xl sm:text-4xl">You scored</p>
            <h1>
              <FitWord text={`${Math.round(activeAttempt.percentage ?? 0)}%`} maxHeight={0.36} />
            </h1>
            <p className="mt-2 text-lg font-bold">
              {activeAttempt.totalAwardedMarks ?? 0} of {activeAttempt.maxMarks ?? 0} marks
            </p>
            <div className="no-print mt-5 flex justify-center items-center gap-3">
              <Button onClick={newPaper}>New Paper</Button>
              <Button look="plain" onClick={() => openPaper(activeExam.id)}>
                Try Again
              </Button>
              <IconButton title="Print result" onClick={() => window.print()}>
                <Printer className="w-5 h-5" />
              </IconButton>
            </div>
          </header>

          <ul className="space-y-4">
            {activeExam.questions.map((q) => {
              const ev = activeAttempt.evaluations.find((e) => e.questionId === q.id);
              const effectiveMarks = ev ? ev.studentOverrideMarks ?? ev.awardedMarks : 0;
              const toImprove = ev ? [...ev.factualErrors, ...ev.missingConcepts, ...ev.improvementSuggestions] : [];
              const details = ev
                ? [ev.explanationQuality, ev.answerStructure, ev.technicalTerminology].filter(Boolean)
                : [];
              return (
                <li key={q.id}>
                  <Panel className="space-y-4">
                    <div className="flex items-start gap-4">
                      <h2 className="flex-1 font-bold leading-snug">
                        <span className="text-[#FF6B5A]">{q.questionNumber}</span> <MathText text={q.questionText} />
                      </h2>
                      <span className="shrink-0 font-black tracking-tight text-2xl">
                        {effectiveMarks}
                        <span className="text-[#737373]">/{q.marks}</span>
                      </span>
                    </div>

                    {!ev ? (
                      <p className="text-sm text-[#A7A7A7]">Not checked.</p>
                    ) : (
                      <>
                        {ev.conceptualCorrectness && <p className="text-[#C9C9C9]"><MathText text={ev.conceptualCorrectness} /></p>}
                        <div className="grid md:grid-cols-2 gap-5 text-sm">
                          {ev.importantPointsCovered.length > 0 && (
                            <div>
                              <h3 className="font-bold text-[#34D399] mb-1.5">You got</h3>
                              <ul className="space-y-1.5 list-disc pl-4 marker:text-[#34D399]">
                                {ev.importantPointsCovered.map((pt, i) => (
                                  <li key={i}><MathText text={pt} /></li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {toImprove.length > 0 && (
                            <div>
                              <h3 className="font-bold text-[#FF6B5A] mb-1.5">To fix</h3>
                              <ul className="space-y-1.5 list-disc pl-4 marker:text-[#FF6B5A]">
                                {toImprove.map((pt, i) => (
                                  <li key={i}><MathText text={pt} /></li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                        <div className="no-print">
                          <More label="More">
                            {details.map((d, i) => (
                              <p key={i} className="text-sm text-[#A7A7A7]">
                                {d}
                              </p>
                            ))}
                            <p className="text-sm text-[#A7A7A7]">
                              AI marked this with {ev.confidence} confidence. {ev.aiDisclaimer}
                            </p>
                            {overrideTargetId !== ev.id ? (
                              <Button
                                look="quiet"
                                onClick={() => {
                                  setOverrideTargetId(ev.id);
                                  setOverrideMarks(String(effectiveMarks));
                                  setOverrideNote(ev.studentChallengeNote || '');
                                }}
                              >
                                {canAdjustMarks ? 'Change marks' : 'Marks look wrong?'}
                              </Button>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                {canAdjustMarks && (
                                  <input
                                    type="number"
                                    step="0.5"
                                    min={0}
                                    max={ev.maxMarks}
                                    aria-label={`Marks out of ${ev.maxMarks}`}
                                    value={overrideMarks}
                                    onChange={(e) => setOverrideMarks(e.target.value)}
                                    className={`${INPUT} max-w-24`}
                                  />
                                )}
                                <input
                                  value={overrideNote}
                                  onChange={(e) => setOverrideNote(e.target.value)}
                                  placeholder="Why?"
                                  aria-label="Why?"
                                  className={`${INPUT} flex-1 min-w-48 w-auto`}
                                />
                                <Button className="h-12" onClick={() => void handleSaveOverride(ev.id)}>
                                  {canAdjustMarks ? 'Save' : 'Send'}
                                </Button>
                              </div>
                            )}
                          </More>
                        </div>
                      </>
                    )}
                  </Panel>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
};
