import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileCheck2,
  FileText,
  Flag,
  GraduationCap,
  Loader2,
  Plus,
  Printer,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { studioApi } from '@/services/studioApi';
import { useStudioStore } from '@/store/useStudioStore';
import {
  type AutosaveStatus,
  buildAnswerDraftPayload,
  computeRemainingSecondsFromDeadline,
  createTimedExamController,
} from '@/utils/timedExamHelpers';
import { runMappingThenEvaluate } from '@/utils/studioReliability';
import type {
  ExamDifficulty,
  ExamGenMode,
  ExamQuestionType,
  SectionPatternSpec,
  StudioWorkflowStep,
} from '@/types/studio';

const THEORY_QUESTION_TYPES: Array<{ id: ExamQuestionType; label: string }> = [
  { id: 'short_answer', label: 'Short Answer' },
  { id: 'long_answer', label: 'Long Answer' },
  { id: 'definition', label: 'Definitions' },
  { id: 'explain', label: 'Explain & Discuss' },
  { id: 'compare', label: 'Compare & Differentiate' },
  { id: 'descriptive', label: 'Descriptive' },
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
  const [confirmCustomScheme, setConfirmCustomScheme] = useState<boolean>(true);
  const [sections, setSections] = useState<SectionPatternSpec[]>([
    { name: 'Section A — Short Questions', questionCount: 4, marksPerQuestion: 5, questionType: 'short_answer' },
    { name: 'Section B — Long Questions', questionCount: 2, marksPerQuestion: 10, questionType: 'long_answer' },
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
            setActionError('Exam duration expired — answers were automatically submitted.');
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

  const handleSaveDraft = async () => {
    if (!activeAttempt || !activeExam || activeAttempt.status !== 'in_progress') return;
    if (timedControllerRef.current) {
      await timedControllerRef.current.triggerAutosave();
      return;
    }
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Autosave failed.';
      setAutosaveStatus({ status: 'error', error: msg });
      setActionError(msg);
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
        setActionError('Exam duration expired — answers were automatically submitted.');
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
      setActionError(err instanceof Error ? err.message : 'AI answer evaluation failed.');
    } finally {
      setEvaluating(false);
    }
  };
  evaluateAttemptFnRef.current = handleEvaluateAttempt;

  const handleGenerateMock = async (e: React.FormEvent) => {
    e.preventDefault();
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
        subjectName: customSubjectName.trim() || undefined,
        resourceIds: selectedResourceIds,
        mode: genMode,
        totalMarks: genMode === 'university_pattern' ? sectionTotal : totalMarks,
        durationMinutes,
        difficulty,
        questionCount: genMode === 'university_pattern' ? sectionQCount : questionCount,
        questionTypes: selectedTypes.length ? selectedTypes : ['short_answer'],
        focusTopics: topicsList,
        includePyqInspired,
        confirmCustomScheme,
        sectionPattern: genMode === 'university_pattern' ? sections : undefined,
      });
      upsertExam(generated);
      setStudioStep('paper');
      void refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to generate mock exam.');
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
      setActionError(err instanceof Error ? err.message : 'Could not start exam attempt.');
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
        err instanceof Error ? err.message : 'Handwritten PDF processing failed.'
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
      setActionError(err instanceof Error ? err.message : 'Failed to save question mappings.');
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
      setActionError(err instanceof Error ? err.message : 'Failed to save review request.');
    }
  };

  const steps: Array<{ id: StudioWorkflowStep; label: string; enabled: boolean }> = [
    { id: 'configure', label: '1. Configure Mock', enabled: true },
    { id: 'paper', label: '2. Question Paper', enabled: Boolean(activeExam) },
    { id: 'exam', label: '3. Timed Attempt', enabled: Boolean(activeExam) },
    { id: 'handwritten', label: '4. Handwritten PDF', enabled: Boolean(activeExam) },
    {
      id: 'results',
      label: '5. AI Evaluation',
      enabled: Boolean(activeAttempt && activeAttempt.status === 'evaluated'),
    },
  ];

  const currentQuestion = activeExam?.questions[currentQIndex] || null;

  return (
    <div className="space-y-5">
      {/* Workflow Stepper */}
      <div className="no-print flex flex-wrap items-center gap-2 bg-[#12151A] border border-[#252A34] rounded-2xl p-2.5">
        {steps.map((step) => (
          <button
            key={step.id}
            type="button"
            disabled={!step.enabled}
            onClick={() => setStudioStep(step.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
              studioStep === step.id
                ? 'bg-[#34D399] text-[#0B0D10]'
                : step.enabled
                ? 'text-[#E5E7EB] hover:bg-[#1D222B]'
                : 'text-[#4B5563] cursor-not-allowed'
            }`}
          >
            {step.label}
          </button>
        ))}
      </div>

      {actionError && (
        <div className="no-print rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {/* ================================================= */}
      {/* STEP 1: CONFIGURE MOCK EXAMINATION                */}
      {/* ================================================= */}
      {studioStep === 'configure' && (
        <form onSubmit={handleGenerateMock} className="space-y-5">
          {capabilities && !capabilities.aiConfigured && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs text-amber-200">
              AI generation requires <code className="font-mono">AI_API_KEY</code> in <code className="font-mono">backend/.env</code>. Generation will return a clear 503 if unconfigured.
            </div>
          )}

          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[#34D399]" />
                <span>Step 1 — Subject & Source Study Materials</span>
              </h2>
              <button
                type="button"
                onClick={() => setActiveNav('resources')}
                className="text-xs text-[#34D399] hover:underline"
              >
                Manage / Upload PDFs →
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Select Subject</label>
                <select
                  value={subjectId}
                  onChange={(e) => {
                    setSubjectId(e.target.value);
                    setSelectedResourceIds([]);
                  }}
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                >
                  <option value="">Use Custom Subject / All Resources</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.code ? `(${s.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Subject Title Override</label>
                <input
                  type="text"
                  value={customSubjectName}
                  onChange={(e) => setCustomSubjectName(e.target.value)}
                  placeholder="e.g. Operating Systems"
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            {/* Study Resources Picker */}
            <div className="space-y-2">
              <div className="text-[11px] text-[#9CA3AF]">
                Attach uploaded syllabus, notes, question banks, or PYQs ({subjectResources.length} available)
              </div>
              {subjectResources.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#252A34] p-4 text-xs text-[#9CA3AF] flex items-center justify-between gap-3">
                  <span>No PDFs uploaded yet for this subject. You can specify focus topics below or upload PDFs first.</span>
                  <button
                    type="button"
                    onClick={() => setActiveNav('resources')}
                    className="px-3 py-1.5 rounded-lg bg-[#171B22] border border-[#252A34] text-white shrink-0"
                  >
                    Upload PDFs
                  </button>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                  {subjectResources.map((res) => {
                    const checked = selectedResourceIds.includes(res.id);
                    return (
                      <label
                        key={res.id}
                        className={`flex items-start gap-2.5 rounded-xl p-3 border cursor-pointer text-xs ${
                          checked
                            ? 'bg-[#34D399]/10 border-[#34D399]/40'
                            : 'bg-[#171B22] border-[#252A34]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedResourceIds((prev) =>
                              checked ? prev.filter((id) => id !== res.id) : [...prev, res.id]
                            )
                          }
                          className="mt-0.5 accent-[#34D399]"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{res.filename}</div>
                          <div className="text-[10px] text-[#9CA3AF]">
                            {res.resourceType.toUpperCase()} · {res.pageCount}p · {res.extractedQuestions.length} Qs
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Chapter / Focus Topics (comma-separated, required if no PDFs attached)
              </label>
              <input
                type="text"
                value={focusTopicsInput}
                onChange={(e) => setFocusTopicsInput(e.target.value)}
                placeholder="e.g. Process Scheduling, Deadlocks, Virtual Memory, Paging"
                className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
            <h2 className="text-sm font-bold text-white">Step 2 — Paper Blueprint & Rules</h2>

            <div className="grid sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setGenMode('custom_practice')}
                className={`rounded-xl p-3.5 border text-left ${
                  genMode === 'custom_practice'
                    ? 'bg-[#34D399]/12 border-[#34D399]/40'
                    : 'bg-[#171B22] border-[#252A34]'
                }`}
              >
                <div className="text-xs font-bold text-white">Custom Practice Mock</div>
                <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                  Choose total marks, duration, difficulty, and theory question types cleanly.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setGenMode('university_pattern')}
                className={`rounded-xl p-3.5 border text-left ${
                  genMode === 'university_pattern'
                    ? 'bg-[#34D399]/12 border-[#34D399]/40'
                    : 'bg-[#171B22] border-[#252A34]'
                }`}
              >
                <div className="text-xs font-bold text-white">University Pattern Mock</div>
                <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                  Follow explicit section marking structure + past-paper style framing.
                </div>
              </button>
            </div>

            {genMode === 'custom_practice' ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Total Marks</label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={totalMarks}
                    onChange={(e) => setTotalMarks(Number(e.target.value) || 40)}
                    className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Questions</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value) || 6)}
                    className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Duration (min)</label>
                  <input
                    type="number"
                    min={5}
                    max={360}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                    className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Difficulty</label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as ExamDifficulty)}
                    className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                  >
                    <option value="mixed">Mixed</option>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Confirm University Section Scheme (Total:{' '}
                    {sections.reduce((acc, s) => acc + s.questionCount * s.marksPerQuestion, 0)} marks)
                  </span>
                  <button
                    type="button"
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
                    className="inline-flex items-center gap-1 text-xs text-[#34D399]"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Section
                  </button>
                </div>
                {sections.map((sec, idx) => (
                  <div
                    key={idx}
                    className="grid sm:grid-cols-6 gap-2 rounded-xl bg-[#171B22] border border-[#252A34] p-3 text-xs"
                  >
                    <input
                      type="text"
                      value={sec.name}
                      onChange={(e) =>
                        setSections((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s))
                        )
                      }
                      className="sm:col-span-2 rounded-lg bg-[#12151A] border border-[#252A34] px-2.5 py-1.5 text-white"
                    />
                    <select
                      value={sec.questionType}
                      onChange={(e) =>
                        setSections((prev) =>
                          prev.map((s, i) =>
                            i === idx
                              ? { ...s, questionType: e.target.value as ExamQuestionType }
                              : s
                          )
                        )
                      }
                      title="Section Question Type"
                      className="rounded-lg bg-[#12151A] border border-[#252A34] px-2 py-1.5 text-white"
                    >
                      <option value="short_answer">Short Answer</option>
                      <option value="long_answer">Long Answer</option>
                      <option value="explain">Explain</option>
                      <option value="compare">Compare</option>
                      <option value="numerical">Numerical</option>
                      <option value="programming">Programming</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={sec.questionCount}
                      onChange={(e) =>
                        setSections((prev) =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, questionCount: Number(e.target.value) || 1 } : s
                          )
                        )
                      }
                      title="Questions"
                      className="rounded-lg bg-[#12151A] border border-[#252A34] px-2.5 py-1.5 text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={sec.marksPerQuestion}
                      onChange={(e) =>
                        setSections((prev) =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, marksPerQuestion: Number(e.target.value) || 1 } : s
                          )
                        )
                      }
                      title="Marks each"
                      className="rounded-lg bg-[#12151A] border border-[#252A34] px-2.5 py-1.5 text-white"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#34D399] font-mono">
                        {sec.questionCount * sec.marksPerQuestion}m
                      </span>
                      {sections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSections((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[#6B7280] hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                <label className="flex items-center gap-2 text-xs text-[#9CA3AF]">
                  <input
                    type="checkbox"
                    checked={confirmCustomScheme}
                    onChange={(e) => setConfirmCustomScheme(e.target.checked)}
                    className="accent-[#34D399]"
                  />
                  <span>Confirm section marking scheme (we never invent official university patterns).</span>
                </label>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] text-[#9CA3AF]">
                Theory Question Formats (AI rubric evaluation covers theory questions in v1)
              </div>
              <div className="flex flex-wrap gap-2">
                {THEORY_QUESTION_TYPES.map((qt) => {
                  const active = selectedTypes.includes(qt.id);
                  return (
                    <button
                      key={qt.id}
                      type="button"
                      onClick={() =>
                        setSelectedTypes((prev) =>
                          active ? prev.filter((t) => t !== qt.id) : [...prev, qt.id]
                        )
                      }
                      className={`px-3 py-1.5 rounded-xl border text-xs ${
                        active
                          ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#34D399] font-semibold'
                          : 'bg-[#171B22] border-[#252A34] text-[#9CA3AF]'
                      }`}
                    >
                      {qt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#9CA3AF]">
              <input
                type="checkbox"
                checked={includePyqInspired}
                onChange={(e) => setIncludePyqInspired(e.target.checked)}
                className="accent-[#34D399]"
              />
              <span>Incorporate PYQ-inspired framing from uploaded papers where available</span>
            </label>

            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90 disabled:opacity-50"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{generating ? 'Generating Mock Examination...' : 'Generate Mock Paper'}</span>
            </button>
          </div>
        </form>
      )}

      {/* ================================================= */}
      {/* STEP 2: QUESTION PAPER PREVIEW & START            */}
      {/* ================================================= */}
      {studioStep === 'paper' && activeExam && (
        <div className="space-y-5">
          <div className="no-print rounded-2xl bg-[#12151A] border border-[#252A34] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-white">{activeExam.title}</h2>
              <p className="text-xs text-[#9CA3AF] mt-1">
                {activeExam.totalMarks} Total Marks · {activeExam.durationMinutes} Minutes ·{' '}
                {activeExam.questions.length} Questions · {activeExam.difficulty} difficulty
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs font-medium text-[#E5E7EB]"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Paper</span>
              </button>
              <button
                type="button"
                onClick={() => handleStartExam('handwritten_pdf')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 border border-sky-500/35 text-xs font-semibold text-sky-300"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Submit Handwritten Answer PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleStartExam('typed')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Start Timed Exam</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
            <div className="text-xs text-[#9CA3AF]">
              Practice Question Paper — Generated from uploaded resources for preparation only (not an official forecast).
            </div>

            <div className="space-y-3">
              {activeExam.questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-xl bg-[#171B22] border border-[#252A34] p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-[#9CA3AF]">
                        <span className="font-bold text-[#34D399]">Q{q.questionNumber}</span>
                        {q.sectionName && <span>· {q.sectionName}</span>}
                        {q.topic && <span>· Topic: {q.topic}</span>}
                        <span className="uppercase">· {q.questionType.replace('_', ' ')}</span>
                      </div>
                      <p className="text-sm text-white leading-relaxed">{q.questionText}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-1 rounded-lg bg-[#12151A] border border-[#252A34] font-mono text-xs font-semibold text-[#34D399]">
                        {q.marks} Marks
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQId(q.id);
                          setEditQText(q.questionText);
                          setEditQMarks(q.marks);
                        }}
                        className="no-print p-1.5 rounded-lg text-[#9CA3AF] hover:text-white"
                        title="Edit question"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {q.sourceProvenance.length > 0 && (
                    <div className="text-[11px] text-[#6B7280] flex flex-wrap gap-2">
                      {q.sourceProvenance.map((prov, idx) => (
                        <span key={idx}>
                          Source: {prov.filename}
                          {prov.pageNumber ? ` (p.${prov.pageNumber})` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {editingQId && (
            <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
              <div className="w-full max-w-lg rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
                <h3 className="text-sm font-bold text-white">Edit Question</h3>
                <textarea
                  rows={4}
                  value={editQText}
                  onChange={(e) => setEditQText(e.target.value)}
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] p-3 text-xs text-white"
                />
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Marks</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={editQMarks}
                    onChange={(e) => setEditQMarks(Number(e.target.value) || 1)}
                    className="w-28 rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingQId(null)}
                    className="px-3 py-1.5 rounded-xl bg-[#171B22] border border-[#252A34] text-xs text-[#9CA3AF]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const updated = await studioApi.updateExam(activeExam.id, {
                        questions: [{ id: editingQId, questionText: editQText, marks: editQMarks }],
                      });
                      upsertExam(updated);
                      setEditingQId(null);
                    }}
                    className="px-4 py-1.5 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================= */}
      {/* STEP 3: TIMED EXAMINATION RUNNER                  */}
      {/* ================================================= */}
      {studioStep === 'exam' && activeExam && (
        <div className="space-y-4">
          {/* Timer Header */}
          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-[#9CA3AF]">{activeExam.title}</div>
              <div className="text-sm font-bold text-white">
                Question {currentQIndex + 1} of {activeExam.questions.length}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {autosaveStatus.status === 'saved' && autosaveStatus.savedAt && (
                <span className="text-[11px] text-[#34D399]">
                  Saved {new Date(autosaveStatus.savedAt).toLocaleTimeString()}
                </span>
              )}
              {autosaveStatus.status === 'error' && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-rose-300">
                  <span>{autosaveStatus.conflict ? 'Version conflict' : 'Save failed'}</span>
                  {autosaveStatus.conflict && (
                    <button
                      type="button"
                      onClick={() => void refreshAll()}
                      className="underline font-semibold hover:text-white"
                    >
                      Reload
                    </button>
                  )}
                </span>
              )}
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-sm font-bold border ${
                  remainingSeconds <= 300
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    : 'bg-[#171B22] border-[#252A34] text-[#34D399]'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>{formatSeconds(remainingSeconds)}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                disabled={savingDraft}
                className="px-3 py-1.5 rounded-xl bg-[#171B22] border border-[#252A34] text-xs text-[#E5E7EB]"
              >
                {savingDraft ? 'Saving...' : 'Save Draft'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(true)}
                disabled={submittingAttempt || evaluating}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit & Evaluate</span>
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-4 gap-4">
            {/* Navigator */}
            <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4 space-y-3">
              <div className="text-xs font-bold text-white">Questions</div>
              <div className="grid grid-cols-5 lg:grid-cols-3 gap-2">
                {activeExam.questions.map((q, idx) => {
                  const ans = draftAnswers[q.id];
                  const answered = Boolean(ans?.text?.trim());
                  const marked = Boolean(ans?.review);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentQIndex(idx)}
                      className={`relative py-2 rounded-xl border text-xs font-semibold ${
                        currentQIndex === idx
                          ? 'bg-[#34D399] text-[#0B0D10] border-[#34D399]'
                          : answered
                          ? 'bg-[#34D399]/15 border-[#34D399]/35 text-[#34D399]'
                          : 'bg-[#171B22] border-[#252A34] text-[#9CA3AF]'
                      }`}
                    >
                      {q.questionNumber}
                      {marked && (
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400" />
                      )}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setStudioStep('handwritten')}
                className="w-full py-2 px-3 rounded-xl bg-[#171B22] border border-[#252A34] text-[11px] text-sky-300 hover:border-sky-400/50"
              >
                Switch to Handwritten PDF Upload
              </button>
            </div>

            {/* Active Question Editor */}
            {currentQuestion && (
              <div className="lg:col-span-3 rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-[#34D399] font-semibold">
                      Q{currentQuestion.questionNumber} · {currentQuestion.topic || 'General'} ·{' '}
                      {currentQuestion.marks} Marks
                    </div>
                    <p className="text-base text-white font-medium mt-1 leading-relaxed">
                      {currentQuestion.questionText}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftAnswers((prev) => ({
                        ...prev,
                        [currentQuestion.id]: {
                          text: prev[currentQuestion.id]?.text || '',
                          review: !prev[currentQuestion.id]?.review,
                        },
                      }))
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs shrink-0 ${
                      draftAnswers[currentQuestion.id]?.review
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-[#171B22] border-[#252A34] text-[#9CA3AF]'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>{draftAnswers[currentQuestion.id]?.review ? 'Marked' : 'Mark Review'}</span>
                  </button>
                </div>

                {!currentQuestion.evaluationSupported && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200">
                    {currentQuestion.evaluationSupportNote}
                  </div>
                )}

                <textarea
                  rows={12}
                  value={draftAnswers[currentQuestion.id]?.text || ''}
                  onChange={(e) =>
                    setDraftAnswers((prev) => ({
                      ...prev,
                      [currentQuestion.id]: {
                        text: e.target.value,
                        review: Boolean(prev[currentQuestion.id]?.review),
                      },
                    }))
                  }
                  placeholder="Write your detailed answer here..."
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] p-4 text-sm text-white leading-relaxed focus:outline-none focus:border-[#34D399]"
                />

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={currentQIndex === 0}
                    onClick={() => setCurrentQIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs text-white disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" /> Previous
                  </button>
                  <button
                    type="button"
                    disabled={currentQIndex >= activeExam.questions.length - 1}
                    onClick={() =>
                      setCurrentQIndex((i) => Math.min(activeExam.questions.length - 1, i + 1))
                    }
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs text-white disabled:opacity-40"
                  >
                    Next <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {confirmSubmitOpen && (
            <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
              <div className="w-full max-w-md rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
                <h3 className="text-sm font-bold text-white">Submit Mock Examination?</h3>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  You answered{' '}
                  {activeExam.questions.filter((q) => Boolean(draftAnswers[q.id]?.text?.trim())).length}{' '}
                  of {activeExam.questions.length} questions. Submitting will run rubric-based AI evaluation.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSubmitOpen(false)}
                    className="px-3.5 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs text-[#9CA3AF]"
                  >
                    Continue Writing
                  </button>
                  <button
                    type="button"
                    disabled={submittingAttempt || evaluating}
                    onClick={() => void handleFinalSubmit(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold"
                  >
                    {(submittingAttempt || evaluating) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Confirm Submit & Grade</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================= */}
      {/* STEP 4: HANDWRITTEN ANSWER SHEET UPLOAD & MAPPING */}
      {/* ================================================= */}
      {studioStep === 'handwritten' && activeExam && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-white">Upload Handwritten Answer Sheet PDF</h2>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                Write answers on paper, combine your scanned/photographed pages into a single PDF (up to 40 pages), and upload below for multimodal transcription & question mapping.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <label className="flex-1 rounded-xl bg-[#171B22] border border-dashed border-[#252A34] hover:border-[#34D399]/50 px-4 py-3 text-xs text-[#E5E7EB] flex items-center gap-2.5 cursor-pointer">
                <FileText className="w-4 h-4 text-[#34D399] shrink-0" />
                <span className="truncate">
                  {handwrittenFile ? handwrittenFile.name : 'Choose multi-page answer sheet PDF...'}
                </span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => setHandwrittenFile(e.target.files?.[0] || null)}
                />
              </label>

              <button
                type="button"
                disabled={!handwrittenFile || uploadingHandwritten}
                onClick={handleUploadHandwritten}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                {uploadingHandwritten ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>{uploadingHandwritten ? 'Reading Pages...' : 'Process Answer Sheet'}</span>
              </button>
            </div>
          </div>

          {activeAttempt && activeAttempt.answers.length > 0 && (
            <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Transcription & Question Mapping Review ({activeAttempt.answers.length} segments)
                  </h3>
                  <p className="text-xs text-[#9CA3AF]">
                    Verify that each transcribed answer maps to the right exam question before AI evaluation.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveMappings}
                    disabled={savingMappings}
                    className="px-3.5 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs font-semibold text-white"
                  >
                    {savingMappings ? 'Saving...' : 'Save Edits'}
                  </button>
                  <button
                    type="button"
                    disabled={evaluating || savingMappings}
                    onClick={() =>
                      void runMappingThenEvaluate(handleSaveMappings, () =>
                        handleEvaluateAttempt(activeAttempt.id)
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold disabled:opacity-50"
                  >
                    {evaluating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>{evaluating ? 'Evaluating...' : 'Evaluate Answers with AI'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {activeAttempt.answers.map((ans) => {
                  const draft = mappingDraft[ans.id] || {
                    questionId: ans.questionId || '',
                    text: ans.ocrExtractedText || ans.typedAnswer || '',
                  };
                  return (
                    <div
                      key={ans.id}
                      className={`rounded-xl bg-[#171B22] border p-4 space-y-3 ${
                        ans.needsReview || !draft.questionId
                          ? 'border-amber-500/40'
                          : 'border-[#252A34]'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-white">
                            Detected: {ans.detectedQuestionLabel || 'Unlabeled'}
                          </span>
                          <span className="text-[#9CA3AF]">
                            Pages: {ans.sourcePages.length ? ans.sourcePages.join(', ') : '—'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] ${
                              ans.ocrConfidence === 'high'
                                ? 'bg-[#34D399]/15 text-[#34D399]'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            OCR: {ans.ocrConfidence}
                          </span>
                        </div>

                        <select
                          value={draft.questionId}
                          onChange={(e) =>
                            setMappingDraft((prev) => ({
                              ...prev,
                              [ans.id]: { ...draft, questionId: e.target.value },
                            }))
                          }
                          className="rounded-lg bg-[#12151A] border border-[#252A34] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="">— Select Question —</option>
                          {activeExam.questions.map((q) => (
                            <option key={q.id} value={q.id}>
                              Q{q.questionNumber}: {q.questionText.slice(0, 60)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <textarea
                        rows={4}
                        value={draft.text}
                        onChange={(e) =>
                          setMappingDraft((prev) => ({
                            ...prev,
                            [ans.id]: { ...draft, text: e.target.value },
                          }))
                        }
                        className="w-full rounded-xl bg-[#12151A] border border-[#252A34] p-3 text-xs text-white leading-relaxed"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================= */}
      {/* STEP 5: EVALUATION RESULTS REPORT                 */}
      {/* ================================================= */}
      {studioStep === 'results' && activeExam && activeAttempt && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34D399]">
                <FileCheck2 className="w-4 h-4" />
                <span>Evaluation Report — {activeExam.title}</span>
              </div>
              <div className="text-2xl font-bold text-white">
                {activeAttempt.totalAwardedMarks ?? 0} / {activeAttempt.maxMarks ?? 0}{' '}
                <span className="text-[#34D399]">({activeAttempt.percentage ?? 0}%)</span>
              </div>
              <p className="text-xs text-[#9CA3AF]">{activeAttempt.overallFeedback}</p>
            </div>

            <div className="no-print flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs font-semibold text-white"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Export Report</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {activeExam.questions.map((q) => {
              const ev = activeAttempt.evaluations.find((e) => e.questionId === q.id);
              const effectiveMarks = ev
                ? ev.studentOverrideMarks !== null && ev.studentOverrideMarks !== undefined
                  ? ev.studentOverrideMarks
                  : ev.awardedMarks
                : 0;

              return (
                <div
                  key={q.id}
                  className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[#34D399]">
                        Q{q.questionNumber} · {q.topic || 'General'}
                      </div>
                      <h3 className="text-sm font-semibold text-white mt-0.5">{q.questionText}</h3>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-white">
                        {effectiveMarks} / {q.marks}
                      </div>
                      {ev && (
                        <div className="text-[10px] text-[#9CA3AF] capitalize">
                          Confidence: {ev.confidence}
                        </div>
                      )}
                    </div>
                  </div>

                  {ev && (
                    <div className="space-y-3 text-xs">
                      {ev.conceptualCorrectness && (
                        <p className="text-[#E5E7EB] leading-relaxed">{ev.conceptualCorrectness}</p>
                      )}

                      <div className="grid md:grid-cols-2 gap-3">
                        <div className="rounded-xl bg-[#34D399]/8 border border-[#34D399]/25 p-3 space-y-1.5">
                          <div className="font-semibold text-[#34D399] flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Important Points Covered</span>
                          </div>
                          {ev.importantPointsCovered.length === 0 ? (
                            <p className="text-[#9CA3AF]">None identified.</p>
                          ) : (
                            <ul className="list-disc list-inside text-[#E5E7EB] space-y-1">
                              {ev.importantPointsCovered.map((pt, i) => (
                                <li key={i}>{pt}</li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="rounded-xl bg-[#FF6B5A]/8 border border-[#FF6B5A]/25 p-3 space-y-1.5">
                          <div className="font-semibold text-[#FF6B5A]">Missing Concepts & Suggestions</div>
                          {[...ev.missingConcepts, ...ev.improvementSuggestions].length === 0 ? (
                            <p className="text-[#9CA3AF]">No major gaps noted.</p>
                          ) : (
                            <ul className="list-disc list-inside text-[#E5E7EB] space-y-1">
                              {ev.missingConcepts.map((mc, i) => (
                                <li key={`m-${i}`}>{mc}</li>
                              ))}
                              {ev.improvementSuggestions.map((imp, i) => (
                                <li key={`imp-${i}`}>{imp}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>

                      {ev.factualErrors.length > 0 && (
                        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-rose-200">
                          <span className="font-semibold">Factual Errors: </span>
                          {ev.factualErrors.join('; ')}
                        </div>
                      )}

                      <div className="text-[11px] text-[#9CA3AF] flex flex-wrap gap-x-4 gap-y-1">
                        {ev.explanationQuality && <span>Depth: {ev.explanationQuality}</span>}
                        {ev.answerStructure && <span>Structure: {ev.answerStructure}</span>}
                        {ev.technicalTerminology && <span>Terminology: {ev.technicalTerminology}</span>}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#252A34]">
                        <span className="text-[11px] text-[#6B7280]">{ev.aiDisclaimer}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setOverrideTargetId(overrideTargetId === ev.id ? null : ev.id);
                            setOverrideMarks(String(effectiveMarks));
                            setOverrideNote(ev.studentChallengeNote || '');
                          }}
                          className="no-print text-xs text-[#34D399] hover:underline"
                        >
                          {canAdjustMarks ? 'Adjust / Review Marks' : 'Request Review / Dispute'}
                        </button>
                      </div>

                      {overrideTargetId === ev.id && (
                        <div className="no-print rounded-xl bg-[#171B22] border border-[#252A34] p-3 space-y-2">
                          {canAdjustMarks && (
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="text-[#9CA3AF]">Reviewer Marks (max {ev.maxMarks}):</label>
                              <input
                                type="number"
                                step="0.5"
                                min={0}
                                max={ev.maxMarks}
                                value={overrideMarks}
                                onChange={(e) => setOverrideMarks(e.target.value)}
                                className="w-24 rounded-lg bg-[#12151A] border border-[#252A34] px-2.5 py-1 text-xs text-white"
                              />
                            </div>
                          )}
                          <input
                            type="text"
                            value={overrideNote}
                            onChange={(e) => setOverrideNote(e.target.value)}
                            placeholder="Review reason / justification..."
                            className="w-full rounded-lg bg-[#12151A] border border-[#252A34] px-3 py-1.5 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveOverride(ev.id)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#34D399] text-[#0B0D10] text-xs font-bold"
                          >
                            {canAdjustMarks ? 'Save Reviewer Adjustment' : 'Submit Review Request'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
