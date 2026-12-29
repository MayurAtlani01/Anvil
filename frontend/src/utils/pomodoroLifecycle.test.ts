import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  claimPhaseCompletion,
  computeSafeElapsedMs,
} from './pomodoroLifecycle.ts';

test('BUG-014 bounds focus duration against sleep inflation and negative clock skew', () => {
  const start = 1_000_000;
  // 8-hour laptop sleep with 25 min planned session -> capped at 25 min + 2 min grace
  const sleepEnd = start + 8 * 60 * 60 * 1000;
  const bounded = computeSafeElapsedMs(start, sleepEnd, 25 * 60 * 1000);
  assert.equal(bounded, 25 * 60 * 1000 + 120_000);

  // Negative clock skew clamps cleanly to minimum positive second without negative duration
  const skewed = computeSafeElapsedMs(start, start - 50_000, 25 * 60 * 1000);
  assert.equal(skewed, 1000);
});

test('BUG-014 durable phase claim prevents concurrent SW alarm and SidePanel double-recording', async () => {
  const backing: Record<string, unknown> = {};
  const storageAdapter = {
    async get<T>(key: string): Promise<T | null> {
      await new Promise((r) => setTimeout(r, 10));
      return (backing[key] as T) ?? null;
    },
    async set(key: string, val: unknown): Promise<void> {
      backing[key] = structuredClone(val);
    },
  };

  const phaseKey = '1700000000000:focus';
  // Concurrent invocations across SW + SidePanel
  const [first, second, third] = await Promise.all([
    claimPhaseCompletion(storageAdapter, phaseKey, 1_700_001_500_000),
    claimPhaseCompletion(storageAdapter, phaseKey, 1_700_001_500_001),
    claimPhaseCompletion(storageAdapter, phaseKey, 1_700_001_500_002),
  ]);

  assert.equal([first, second, third].filter(Boolean).length, 1);
  // Distinct phase can still be claimed cleanly
  const nextPhase = await claimPhaseCompletion(storageAdapter, '1700002000000:focus', 1_700_003_500_000);
  assert.equal(nextPhase, true);
});
