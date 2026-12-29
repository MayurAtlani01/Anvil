import {
  PomodoroPhase,
  PomodoroPreset,
  PomodoroSessionRecord,
  PomodoroState,
} from '@/types';
import { storage } from '@/services/storage/storage';
import { progressService } from '@/services';
import { claimPhaseCompletion, computeSafeElapsedMs } from '@/utils/pomodoroLifecycle';

export const EXAM_POMODORO_STATE_KEY = 'anvil_exam_pomodoro_state';
export const EXAM_POMODORO_SESSIONS_KEY = 'anvil_exam_pomodoro_sessions';
export const EXAM_POMODORO_ALARM_NAME = 'anvil_exam_pomodoro_end';

export const PRESET_DURATIONS: Record<
  Exclude<PomodoroPreset, 'custom'>,
  { focusMinutes: number; breakMinutes: number; label: string }
> = {
  '25_5': { focusMinutes: 25, breakMinutes: 5, label: '25 / 5' },
  '50_10': { focusMinutes: 50, breakMinutes: 10, label: '50 / 10' },
};

export function createDefaultPomodoroState(): PomodoroState {
  return {
    status: 'idle',
    phase: 'focus',
    preset: '25_5',
    focusMinutes: 25,
    breakMinutes: 5,
    startTimestamp: null,
    endTimestamp: null,
    remainingMs: 25 * 60 * 1000,
    completedCycles: 0,
    lastCompletedPhaseId: null,
  };
}

export function normalizePomodoroState(raw: unknown): PomodoroState {
  const defaults = createDefaultPomodoroState();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<PomodoroState>;

  const preset: PomodoroPreset =
    obj.preset === '25_5' || obj.preset === '50_10' || obj.preset === 'custom'
      ? obj.preset
      : defaults.preset;

  const focusMinutes =
    typeof obj.focusMinutes === 'number' && Number.isFinite(obj.focusMinutes) && obj.focusMinutes >= 1 && obj.focusMinutes <= 180
      ? Math.round(obj.focusMinutes)
      : defaults.focusMinutes;

  const breakMinutes =
    typeof obj.breakMinutes === 'number' && Number.isFinite(obj.breakMinutes) && obj.breakMinutes >= 1 && obj.breakMinutes <= 60
      ? Math.round(obj.breakMinutes)
      : defaults.breakMinutes;

  const phase: PomodoroPhase = obj.phase === 'break' ? 'break' : 'focus';
  const status =
    obj.status === 'running' || obj.status === 'paused' ? obj.status : 'idle';

  const startTimestamp =
    typeof obj.startTimestamp === 'number' && Number.isFinite(obj.startTimestamp)
      ? obj.startTimestamp
      : null;

  const endTimestamp =
    typeof obj.endTimestamp === 'number' && Number.isFinite(obj.endTimestamp)
      ? obj.endTimestamp
      : null;

  const phaseDurationMs = (phase === 'focus' ? focusMinutes : breakMinutes) * 60 * 1000;
  const remainingMs =
    typeof obj.remainingMs === 'number' && Number.isFinite(obj.remainingMs) && obj.remainingMs >= 0
      ? obj.remainingMs
      : phaseDurationMs;

  return {
    status: status === 'running' && endTimestamp === null ? 'idle' : status,
    phase,
    preset,
    focusMinutes,
    breakMinutes,
    startTimestamp,
    endTimestamp,
    remainingMs,
    completedCycles:
      typeof obj.completedCycles === 'number' && Number.isFinite(obj.completedCycles) && obj.completedCycles >= 0
        ? obj.completedCycles
        : 0,
    lastCompletedPhaseId:
      typeof obj.lastCompletedPhaseId === 'string' ? obj.lastCompletedPhaseId : null,
    subjectId: typeof obj.subjectId === 'string' ? obj.subjectId : undefined,
    subjectName: typeof obj.subjectName === 'string' ? obj.subjectName : undefined,
    chapterId: typeof obj.chapterId === 'string' ? obj.chapterId : undefined,
    chapterTitle: typeof obj.chapterTitle === 'string' ? obj.chapterTitle : undefined,
    focusTitle: typeof obj.focusTitle === 'string' ? obj.focusTitle : undefined,
    focusContext: typeof obj.focusContext === 'string' ? obj.focusContext : undefined,
    sourceUrl: typeof obj.sourceUrl === 'string' ? obj.sourceUrl : undefined,
    sourceTitle: typeof obj.sourceTitle === 'string' ? obj.sourceTitle : undefined,
  };
}

export function normalizePomodoroSessions(raw: unknown): PomodoroSessionRecord[] {
  if (!Array.isArray(raw)) return [];
  const valid: PomodoroSessionRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<PomodoroSessionRecord>;
    if (typeof s.id !== 'string' || !s.id || typeof s.startedAt !== 'string' || typeof s.endedAt !== 'string') {
      continue;
    }
    valid.push({
      id: s.id,
      phase: 'focus',
      preset: s.preset === '50_10' || s.preset === 'custom' ? s.preset : '25_5',
      plannedMinutes: typeof s.plannedMinutes === 'number' ? s.plannedMinutes : 25,
      actualMinutes: typeof s.actualMinutes === 'number' ? s.actualMinutes : 25,
      actualSeconds: typeof s.actualSeconds === 'number' ? s.actualSeconds : 1500,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      subjectId: typeof s.subjectId === 'string' ? s.subjectId : undefined,
      subjectName: typeof s.subjectName === 'string' ? s.subjectName : undefined,
      chapterId: typeof s.chapterId === 'string' ? s.chapterId : undefined,
      chapterTitle: typeof s.chapterTitle === 'string' ? s.chapterTitle : undefined,
      focusTitle: typeof s.focusTitle === 'string' ? s.focusTitle : undefined,
    });
  }
  return valid;
}

function hasChromeAlarms(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.alarms);
  } catch {
    return false;
  }
}

export async function schedulePomodoroAlarm(whenMs: number): Promise<void> {
  if (!hasChromeAlarms()) return;
  try {
    await chrome.alarms.clear(EXAM_POMODORO_ALARM_NAME);
    chrome.alarms.create(EXAM_POMODORO_ALARM_NAME, { when: Math.max(Date.now() + 500, whenMs) });
  } catch (err) {
    console.debug('[Exam Pomodoro] Failed to schedule alarm:', err);
  }
}

export async function clearPomodoroAlarm(): Promise<void> {
  if (!hasChromeAlarms()) return;
  try {
    await chrome.alarms.clear(EXAM_POMODORO_ALARM_NAME);
  } catch (err) {
    console.debug('[Exam Pomodoro] Failed to clear alarm:', err);
  }
}

export async function getPomodoroState(): Promise<PomodoroState> {
  const raw = await storage.get<unknown>(EXAM_POMODORO_STATE_KEY, null);
  return normalizePomodoroState(raw);
}

export async function getPomodoroSessions(): Promise<PomodoroSessionRecord[]> {
  const raw = await storage.get<unknown>(EXAM_POMODORO_SESSIONS_KEY, []);
  return normalizePomodoroSessions(raw);
}

async function savePomodoroState(state: PomodoroState): Promise<void> {
  await storage.set(EXAM_POMODORO_STATE_KEY, state);
}

async function appendSessionIfUnique(record: PomodoroSessionRecord): Promise<PomodoroSessionRecord[]> {
  const existing = await getPomodoroSessions();
  if (existing.some((s) => s.id === record.id)) {
    return existing;
  }
  const updated = [record, ...existing].slice(0, 200);
  await storage.set(EXAM_POMODORO_SESSIONS_KEY, updated);

  await progressService
    .recordActivity({
      mode: 'exam',
      activityType: 'pomodoro_completed',
      durationSec: record.actualSeconds,
      metadata: {
        sessionId: record.id,
        subject: record.subjectName || 'General',
        chapter: record.chapterTitle,
        preset: record.preset,
        plannedMinutes: record.plannedMinutes,
      },
    })
    .catch(() => {});

  return updated;
}

let reconcileLock: Promise<{ state: PomodoroState; sessions: PomodoroSessionRecord[] }> | null = null;

/**
 * Reconciles persisted Pomodoro timer state with wall-clock time and Chrome alarms.
 * Safe against MV3 service worker restarts, device sleep delays, and duplicate invocations.
 */
export async function reconcilePomodoroState(
  now: number = Date.now()
): Promise<{ state: PomodoroState; sessions: PomodoroSessionRecord[] }> {
  if (reconcileLock) {
    return reconcileLock;
  }

  reconcileLock = (async () => {
    const state = await getPomodoroState();
    let sessions = await getPomodoroSessions();

    if (state.status !== 'running' || state.endTimestamp === null) {
      await clearPomodoroAlarm();
      return { state, sessions };
    }

    // Still running within current phase
    if (now < state.endTimestamp) {
      if (hasChromeAlarms()) {
        try {
          const existingAlarm = await chrome.alarms.get(EXAM_POMODORO_ALARM_NAME);
          if (!existingAlarm || Math.abs(existingAlarm.scheduledTime - state.endTimestamp) > 2000) {
            await schedulePomodoroAlarm(state.endTimestamp);
          }
        } catch {
          await schedulePomodoroAlarm(state.endTimestamp);
        }
      }
      return { state, sessions };
    }

    // Phase deadline has passed (normal completion OR delayed after device sleep)
    const plannedFocusMs = state.focusMinutes * 60 * 1000;
    const plannedBreakMs = state.breakMinutes * 60 * 1000;

    if (state.phase === 'focus') {
      const startedMs = state.startTimestamp ?? state.endTimestamp - plannedFocusMs;
      const phaseKey = `pom_${startedMs}_${state.endTimestamp}`;

      if (state.lastCompletedPhaseId !== phaseKey) {
        const claimed = await claimPhaseCompletion(storage, phaseKey, now);
        if (claimed) {
          // Bound actual elapsed time against multi-hour laptop sleep & negative clock skew
          const elapsedMs = computeSafeElapsedMs(startedMs, now, plannedFocusMs);
          const actualSeconds = Math.max(1, Math.round(elapsedMs / 1000));
          const actualMinutes = Math.max(1, Math.round(actualSeconds / 60));

          const record: PomodoroSessionRecord = {
            id: phaseKey,
            phase: 'focus',
            preset: state.preset,
            plannedMinutes: state.focusMinutes,
            actualMinutes,
            actualSeconds,
            startedAt: new Date(startedMs).toISOString(),
            endedAt: new Date(Math.min(now, startedMs + elapsedMs)).toISOString(),
            subjectId: state.subjectId,
            subjectName: state.subjectName,
            chapterId: state.chapterId,
            chapterTitle: state.chapterTitle,
            focusTitle: state.focusTitle,
          };
          sessions = await appendSessionIfUnique(record);
        }
      }

      const breakEndTimestamp = state.endTimestamp + plannedBreakMs;

      if (now < breakEndTimestamp) {
        // Automatically transition to break phase using exact remaining break time
        const nextState: PomodoroState = {
          ...state,
          status: 'running',
          phase: 'break',
          startTimestamp: state.endTimestamp,
          endTimestamp: breakEndTimestamp,
          remainingMs: breakEndTimestamp - now,
          completedCycles: state.completedCycles + 1,
          lastCompletedPhaseId: phaseKey,
        };
        await savePomodoroState(nextState);
        await schedulePomodoroAlarm(breakEndTimestamp);
        return { state: nextState, sessions };
      }

      // Both focus and break elapsed while suspended/asleep -> return cleanly to idle focus
      const nextState: PomodoroState = {
        ...state,
        status: 'idle',
        phase: 'focus',
        startTimestamp: null,
        endTimestamp: null,
        remainingMs: plannedFocusMs,
        completedCycles: state.completedCycles + 1,
        lastCompletedPhaseId: phaseKey,
      };
      await savePomodoroState(nextState);
      await clearPomodoroAlarm();
      return { state: nextState, sessions };
    }

    // Break phase finished -> return cleanly to idle focus
    const breakStartMs = state.startTimestamp ?? state.endTimestamp - plannedBreakMs;
    const breakKey = `brk_${breakStartMs}_${state.endTimestamp}`;
    const nextState: PomodoroState = {
      ...state,
      status: 'idle',
      phase: 'focus',
      startTimestamp: null,
      endTimestamp: null,
      remainingMs: plannedFocusMs,
      lastCompletedPhaseId: breakKey,
    };
    await savePomodoroState(nextState);
    await clearPomodoroAlarm();
    return { state: nextState, sessions };
  })();

  try {
    return await reconcileLock;
  } finally {
    reconcileLock = null;
  }
}

export type PomodoroTargetOverrides = Partial<
  Pick<
    PomodoroState,
    | 'preset'
    | 'focusMinutes'
    | 'breakMinutes'
    | 'subjectId'
    | 'subjectName'
    | 'chapterId'
    | 'chapterTitle'
    | 'focusTitle'
    | 'focusContext'
    | 'sourceUrl'
    | 'sourceTitle'
  >
>;

export async function startPomodoro(
  overrides?: PomodoroTargetOverrides
): Promise<PomodoroState> {
  const current = await getPomodoroState();
  const now = Date.now();
  const focusMinutes = overrides?.focusMinutes ?? current.focusMinutes;
  const breakMinutes = overrides?.breakMinutes ?? current.breakMinutes;
  const durationMs =
    (current.phase === 'focus' ? focusMinutes : breakMinutes) * 60 * 1000;

  const endTimestamp = now + durationMs;
  const next: PomodoroState = {
    ...current,
    ...overrides,
    focusMinutes,
    breakMinutes,
    status: 'running',
    startTimestamp: now,
    endTimestamp,
    remainingMs: durationMs,
  };
  await savePomodoroState(next);
  await schedulePomodoroAlarm(endTimestamp);
  return next;
}

export async function pausePomodoro(): Promise<PomodoroState> {
  const { state } = await reconcilePomodoroState();
  if (state.status !== 'running' || state.endTimestamp === null) return state;

  const remainingMs = Math.max(0, state.endTimestamp - Date.now());
  const next: PomodoroState = {
    ...state,
    status: 'paused',
    endTimestamp: null,
    remainingMs,
  };
  await savePomodoroState(next);
  await clearPomodoroAlarm();
  return next;
}

export async function resumePomodoro(): Promise<PomodoroState> {
  const current = await getPomodoroState();
  if (current.status !== 'paused') return current;

  const now = Date.now();
  const remainingMs = Math.max(1000, current.remainingMs);
  const fullPhaseMs =
    (current.phase === 'focus' ? current.focusMinutes : current.breakMinutes) * 60 * 1000;
  const elapsedAlready = Math.max(0, fullPhaseMs - remainingMs);
  const endTimestamp = now + remainingMs;

  const next: PomodoroState = {
    ...current,
    status: 'running',
    startTimestamp: current.startTimestamp ?? now - elapsedAlready,
    endTimestamp,
  };
  await savePomodoroState(next);
  await schedulePomodoroAlarm(endTimestamp);
  return next;
}

export async function resetPomodoro(): Promise<PomodoroState> {
  const current = await getPomodoroState();
  const next: PomodoroState = {
    ...current,
    status: 'idle',
    phase: 'focus',
    startTimestamp: null,
    endTimestamp: null,
    remainingMs: current.focusMinutes * 60 * 1000,
  };
  await savePomodoroState(next);
  await clearPomodoroAlarm();
  return next;
}

export async function skipPomodoroPhase(): Promise<PomodoroState> {
  const current = await getPomodoroState();
  const nextPhase: PomodoroPhase = current.phase === 'focus' ? 'break' : 'focus';
  const nextDurationMs =
    (nextPhase === 'focus' ? current.focusMinutes : current.breakMinutes) * 60 * 1000;

  const next: PomodoroState = {
    ...current,
    status: 'idle',
    phase: nextPhase,
    startTimestamp: null,
    endTimestamp: null,
    remainingMs: nextDurationMs,
  };
  await savePomodoroState(next);
  await clearPomodoroAlarm();
  return next;
}

export async function updatePomodoroConfig(
  patch: PomodoroTargetOverrides
): Promise<PomodoroState> {
  const current = await getPomodoroState();
  const nextFocus = patch.focusMinutes ?? current.focusMinutes;
  const nextBreak = patch.breakMinutes ?? current.breakMinutes;

  const next: PomodoroState = {
    ...current,
    ...patch,
    focusMinutes: nextFocus,
    breakMinutes: nextBreak,
    remainingMs:
      current.status === 'idle'
        ? (current.phase === 'focus' ? nextFocus : nextBreak) * 60 * 1000
        : current.remainingMs,
  };
  await savePomodoroState(next);
  return next;
}
