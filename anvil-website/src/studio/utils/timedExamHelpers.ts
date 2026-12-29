export interface DraftAnswerEntry {
  text: string;
  review: boolean;
}

export type DraftAnswerMap = Record<string, DraftAnswerEntry>;

export interface TimedExamQuestionRef {
  id: string;
}

export interface SubmissionAnswerItem {
  questionId: string;
  typedAnswer: string;
  isMarkedForReview: boolean;
}

export interface AutosaveStatus {
  status: 'idle' | 'saving' | 'saved' | 'error';
  savedAt?: string;
  error?: string;
  conflict?: boolean;
}

export interface DeadlineCalculationInput {
  deadlineAt?: string | null;
  durationMinutes: number;
  timeSpentSeconds?: number;
  nowMs?: number;
}

export interface DeadlineCalculationResult {
  seconds: number;
  authoritative: boolean;
  expired: boolean;
}

export function computeRemainingSecondsFromDeadline({
  deadlineAt,
  durationMinutes,
  timeSpentSeconds = 0,
  nowMs = Date.now(),
}: DeadlineCalculationInput): DeadlineCalculationResult {
  if (deadlineAt) {
    const parsedDeadline = Date.parse(deadlineAt);
    if (!Number.isNaN(parsedDeadline)) {
      const diffSec = Math.floor((parsedDeadline - nowMs) / 1000);
      return {
        seconds: Math.max(0, diffSec),
        authoritative: true,
        expired: parsedDeadline <= nowMs,
      };
    }
  }

  const totalSec = Math.max(0, Math.floor(durationMinutes * 60));
  const elapsed = Math.max(0, Math.floor(timeSpentSeconds));
  const remaining = Math.max(0, totalSec - elapsed);
  return {
    seconds: remaining,
    authoritative: false,
    expired: remaining <= 0,
  };
}

export function buildAnswerDraftPayload(
  questions: readonly TimedExamQuestionRef[],
  drafts: DraftAnswerMap
): SubmissionAnswerItem[] {
  return (questions || []).map((q) => ({
    questionId: q.id,
    typedAnswer: drafts[q.id]?.text || '',
    isMarkedForReview: Boolean(drafts[q.id]?.review),
  }));
}

export function isCasConflictError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b409\b|conflict|stale|newer save/i.test(msg);
}

export interface TimedExamControllerOptions<TSubmitResult = unknown> {
  attemptId: string;
  examId: string;
  initialVersion: number;
  durationMinutes: number;
  timeSpentSeconds?: number;
  deadlineAt?: string | null;
  questions: readonly TimedExamQuestionRef[];
  initialDrafts: DraftAnswerMap;
  autosaveIntervalMs?: number;
  nowFn?: () => number;
  setIntervalFn?: (cb: () => void, ms: number) => unknown;
  clearIntervalFn?: (id: unknown) => void;
  onCountdownTick: (secondsRemaining: number) => void;
  onSaveStatusChange: (status: AutosaveStatus) => void;
  onSaveDraft: (payload: {
    attemptId: string;
    answers: SubmissionAnswerItem[];
    timeSpentSeconds: number;
    expectedVersion: number;
  }) => Promise<{ version: number }>;
  onSubmitAttempt: (payload: {
    attemptId: string;
    answers: SubmissionAnswerItem[];
    timeSpentSeconds: number;
    autoTriggered: boolean;
  }) => Promise<TSubmitResult>;
  onSubmitError?: (err: Error, autoTriggered: boolean) => void;
}

export function createTimedExamController<TSubmitResult = unknown>(
  options: TimedExamControllerOptions<TSubmitResult>
) {
  const autosaveMs = options.autosaveIntervalMs ?? 15_000;
  const nowFn = options.nowFn ?? (() => Date.now());
  const setIntFn =
    options.setIntervalFn ?? ((cb: () => void, ms: number) => window.setInterval(cb, ms));
  const clearIntFn =
    options.clearIntervalFn ?? ((id: unknown) => window.clearInterval(id as number));

  let latestDrafts: DraftAnswerMap = { ...options.initialDrafts };
  let currentVersion = Math.max(1, options.initialVersion || 1);
  let activeDeadlineAt = options.deadlineAt ?? null;
  let disposed = false;
  let autoSubmitted = false;
  let countdownId: unknown = null;
  let autosaveId: unknown = null;
  let inFlightSave: Promise<boolean> | null = null;
  let inFlightSubmit: Promise<TSubmitResult | null> | null = null;

  const getElapsedSeconds = (): number => {
    const calc = computeRemainingSecondsFromDeadline({
      deadlineAt: activeDeadlineAt,
      durationMinutes: options.durationMinutes,
      timeSpentSeconds: options.timeSpentSeconds,
      nowMs: nowFn(),
    });
    return Math.max(0, Math.floor(options.durationMinutes * 60 - calc.seconds));
  };

  const stopTimers = () => {
    if (countdownId !== null) {
      clearIntFn(countdownId);
      countdownId = null;
    }
    if (autosaveId !== null) {
      clearIntFn(autosaveId);
      autosaveId = null;
    }
  };

  const triggerAutosave = async (): Promise<boolean> => {
    if (disposed || inFlightSubmit || autoSubmitted) return false;
    if (inFlightSave) return inFlightSave;

    const run = (async () => {
      options.onSaveStatusChange({ status: 'saving' });
      try {
        const payload = buildAnswerDraftPayload(options.questions, latestDrafts);
        const updated = await options.onSaveDraft({
          attemptId: options.attemptId,
          answers: payload,
          timeSpentSeconds: getElapsedSeconds(),
          expectedVersion: currentVersion,
        });
        if (!disposed) {
          currentVersion = Math.max(currentVersion, updated.version || currentVersion);
          options.onSaveStatusChange({
            status: 'saved',
            savedAt: new Date(nowFn()).toISOString(),
          });
        }
        return true;
      } catch (err) {
        if (!disposed) {
          const msg = err instanceof Error ? err.message : 'Autosave failed.';
          options.onSaveStatusChange({
            status: 'error',
            error: msg,
            conflict: isCasConflictError(err),
          });
        }
        return false;
      } finally {
        inFlightSave = null;
      }
    })();

    inFlightSave = run;
    return run;
  };

  const submitFinal = async ({
    autoTriggered,
  }: {
    autoTriggered: boolean;
  }): Promise<TSubmitResult | null> => {
    if (disposed) return null;
    if (inFlightSubmit) return inFlightSubmit;
    if (autoTriggered && autoSubmitted) return null;

    if (autoTriggered) {
      autoSubmitted = true;
    }

    const run = (async (): Promise<TSubmitResult | null> => {
      if (inFlightSave) {
        try {
          await inFlightSave;
        } catch {
          // Proceed with submission of latest local drafts even if prior autosave failed
        }
      }

      if (disposed) return null;

      try {
        const latestPayload = buildAnswerDraftPayload(options.questions, latestDrafts);
        const result = await options.onSubmitAttempt({
          attemptId: options.attemptId,
          answers: latestPayload,
          timeSpentSeconds: getElapsedSeconds(),
          autoTriggered,
        });
        stopTimers();
        return result;
      } catch (err) {
        const errorObj = err instanceof Error ? err : new Error(String(err || 'Submission failed.'));
        options.onSubmitError?.(errorObj, autoTriggered);
        if (!autoTriggered) {
          // Allow user retry if manual submit failed
          return null;
        }
        return null;
      } finally {
        inFlightSubmit = null;
      }
    })();

    inFlightSubmit = run;
    return run;
  };

  const tickCountdown = () => {
    if (disposed) return;
    const calc = computeRemainingSecondsFromDeadline({
      deadlineAt: activeDeadlineAt,
      durationMinutes: options.durationMinutes,
      timeSpentSeconds: options.timeSpentSeconds,
      nowMs: nowFn(),
    });
    options.onCountdownTick(calc.seconds);
    if (calc.expired && !autoSubmitted && !inFlightSubmit) {
      void submitFinal({ autoTriggered: true });
    }
  };

  return {
    start() {
      if (disposed) return;
      stopTimers();
      tickCountdown();
      if (!autoSubmitted) {
        countdownId = setIntFn(tickCountdown, 1_000);
        autosaveId = setIntFn(() => {
          void triggerAutosave();
        }, autosaveMs);
      }
    },
    updateDrafts(nextDrafts: DraftAnswerMap) {
      latestDrafts = nextDrafts;
    },
    syncAttemptMeta({
      version,
      deadlineAt,
    }: {
      version?: number;
      deadlineAt?: string | null;
    }) {
      if (typeof version === 'number' && version > currentVersion) {
        currentVersion = version;
      }
      if (deadlineAt !== undefined) {
        activeDeadlineAt = deadlineAt;
      }
    },
    triggerAutosave,
    submitFinal,
    dispose() {
      disposed = true;
      stopTimers();
    },
  };
}
