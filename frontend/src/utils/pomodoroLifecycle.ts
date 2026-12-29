export const POMODORO_GRACE_MS = 120_000;
export const POMODORO_CLAIMED_PHASES_KEY = 'anvil_exam_pomodoro_claimed_phases';

export interface SimpleAsyncStorage {
  get<T>(key: string, defaultValue: T): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
}

export function computeSafeElapsedMs(
  startedAtMs: number,
  endedAtMs: number,
  plannedFocusMs: number,
): number {
  const safePlanned = Math.max(60_000, Math.floor(plannedFocusMs));
  const rawElapsed = endedAtMs - startedAtMs;
  if (!Number.isFinite(rawElapsed) || rawElapsed <= 0) {
    return 1000;
  }
  const maxAllowed = safePlanned + POMODORO_GRACE_MS;
  return Math.min(Math.max(1000, Math.floor(rawElapsed)), maxAllowed);
}

let inProcessClaimTail: Promise<unknown> = Promise.resolve();

async function runExclusiveClaim<T>(fn: () => Promise<T>): Promise<T> {
  const lockApi =
    typeof navigator !== 'undefined' && navigator?.locks && typeof navigator.locks.request === 'function'
      ? navigator.locks
      : null;

  const next: Promise<T> = inProcessClaimTail.then(() =>
    lockApi ? (lockApi.request('anvil_pomodoro_phase_claim', () => fn()) as Promise<T>) : fn(),
  );
  inProcessClaimTail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function claimPhaseCompletion(
  storageAdapter: SimpleAsyncStorage,
  phaseKey: string,
  claimedAtMs: number = Date.now(),
): Promise<boolean> {
  if (!phaseKey) return false;

  return runExclusiveClaim(async () => {
    const existing =
      (await storageAdapter.get<Record<string, number>>(POMODORO_CLAIMED_PHASES_KEY, {})) || {};
    if (existing[phaseKey] !== undefined) {
      return false;
    }

    // Keep latest 100 claimed phase keys to avoid unbounded chrome.storage growth
    const entries = Object.entries(existing).slice(-99);
    const updated: Record<string, number> = Object.fromEntries(entries);
    updated[phaseKey] = claimedAtMs;
    await storageAdapter.set(POMODORO_CLAIMED_PHASES_KEY, updated);
    return true;
  });
}
