import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  type AutosaveStatus,
  buildAnswerDraftPayload,
  computeRemainingSecondsFromDeadline,
  createTimedExamController,
  isCasConflictError,
  type SubmissionAnswerItem,
} from './timedExamHelpers.ts';

function createFakeClock() {
  let now = 1_700_000_000_000;
  let nextId = 1;
  const intervals = new Map<number, { fn: () => void; ms: number; nextRun: number }>();
  let intervalCreateCount = 0;

  return {
    now: () => now,
    setNow: (t: number) => {
      now = t;
    },
    getIntervalCreateCount: () => intervalCreateCount,
    getActiveIntervalDelays: () => Array.from(intervals.values()).map((x) => x.ms),
    setIntervalFn: (fn: () => void, ms: number) => {
      const id = nextId++;
      intervalCreateCount += 1;
      intervals.set(id, { fn, ms, nextRun: now + ms });
      return id;
    },
    clearIntervalFn: (id: unknown) => {
      intervals.delete(id as number);
    },
    async advanceBy(ms: number) {
      const target = now + ms;
      while (true) {
        let earliest: { id: number; entry: { fn: () => void; ms: number; nextRun: number } } | null = null;
        for (const [id, entry] of intervals.entries()) {
          if (entry.nextRun <= target && (!earliest || entry.nextRun < earliest.entry.nextRun)) {
            earliest = { id, entry };
          }
        }
        if (!earliest) break;
        now = earliest.entry.nextRun;
        earliest.entry.nextRun += earliest.entry.ms;
        earliest.entry.fn();
        await Promise.resolve();
        await Promise.resolve();
      }
      now = target;
    },
  };
}

describe('BUG-003 timedExamHelpers regression suite', () => {
  it('computes remaining seconds from authoritative server deadlineAt across reloads', () => {
    const nowMs = 1_700_000_100_000;
    const deadlineAt = new Date(nowMs + 425_000).toISOString();

    const res = computeRemainingSecondsFromDeadline({
      deadlineAt,
      durationMinutes: 60,
      timeSpentSeconds: 10,
      nowMs,
    });
    assert.equal(res.authoritative, true);
    assert.equal(res.expired, false);
    assert.equal(res.seconds, 425);

    const expiredRes = computeRemainingSecondsFromDeadline({
      deadlineAt: new Date(nowMs - 5_000).toISOString(),
      durationMinutes: 60,
      timeSpentSeconds: 0,
      nowMs,
    });
    assert.equal(expiredRes.authoritative, true);
    assert.equal(expiredRes.expired, true);
    assert.equal(expiredRes.seconds, 0);

    const fallbackRes = computeRemainingSecondsFromDeadline({
      deadlineAt: null,
      durationMinutes: 30,
      timeSpentSeconds: 120,
      nowMs,
    });
    assert.equal(fallbackRes.authoritative, false);
    assert.equal(fallbackRes.seconds, 1680);
  });

  it('keeps autosave interval running across 1s countdown ticks and saves latest draftAnswers', async () => {
    const clock = createFakeClock();
    const startMs = clock.now();
    const savedCalls: Array<{ expectedVersion: number; answers: SubmissionAnswerItem[] }> = [];

    const controller = createTimedExamController({
      attemptId: 'att_1',
      examId: 'exam_1',
      initialVersion: 1,
      durationMinutes: 30,
      timeSpentSeconds: 0,
      deadlineAt: new Date(startMs + 120_000).toISOString(),
      questions: [{ id: 'q1' }, { id: 'q2' }],
      initialDrafts: { q1: { text: '', review: false } },
      nowFn: clock.now,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
      onCountdownTick: () => {},
      onSaveStatusChange: () => {},
      onSaveDraft: async (payload) => {
        savedCalls.push(structuredClone({ expectedVersion: payload.expectedVersion, answers: payload.answers }));
        return { version: payload.expectedVersion + 1 };
      },
      onSubmitAttempt: async () => ({ submitted: true }),
    });

    controller.start();
    assert.equal(clock.getIntervalCreateCount(), 2);

    await clock.advanceBy(5_000);
    controller.updateDrafts({
      q1: { text: 'Latest OS answer written at t=5s', review: true },
      q2: { text: 'Second answer', review: false },
    });

    await clock.advanceBy(9_000);
    assert.equal(clock.getIntervalCreateCount(), 2);
    assert.equal(savedCalls.length, 0);

    await clock.advanceBy(1_000);
    assert.equal(savedCalls.length, 1);
    assert.equal(savedCalls[0].expectedVersion, 1);
    assert.equal(savedCalls[0].answers[0].typedAnswer, 'Latest OS answer written at t=5s');
    assert.equal(savedCalls[0].answers[0].isMarkedForReview, true);

    controller.dispose();
  });

  it('auto-submits latest answers strictly once when server deadline expires', async () => {
    const clock = createFakeClock();
    const startMs = clock.now();
    const submitCalls: Array<{ autoTriggered: boolean; answers: SubmissionAnswerItem[] }> = [];

    const controller = createTimedExamController({
      attemptId: 'att_exp',
      examId: 'exam_exp',
      initialVersion: 2,
      durationMinutes: 1,
      timeSpentSeconds: 0,
      deadlineAt: new Date(startMs + 3_000).toISOString(),
      questions: [{ id: 'q1' }],
      initialDrafts: { q1: { text: '', review: false } },
      nowFn: clock.now,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
      onCountdownTick: () => {},
      onSaveStatusChange: () => {},
      onSaveDraft: async ({ expectedVersion }) => ({ version: expectedVersion + 1 }),
      onSubmitAttempt: async (payload) => {
        submitCalls.push(structuredClone({ autoTriggered: payload.autoTriggered, answers: payload.answers }));
        return { id: 'att_exp', status: 'submitted' };
      },
    });

    controller.start();
    await clock.advanceBy(1_000);
    controller.updateDrafts({ q1: { text: 'Typed after start, before deadline!', review: false } });

    await clock.advanceBy(5_000);
    assert.equal(submitCalls.length, 1);
    assert.equal(submitCalls[0].autoTriggered, true);
    assert.equal(submitCalls[0].answers[0].typedAnswer, 'Typed after start, before deadline!');

    await controller.submitFinal({ autoTriggered: true });
    assert.equal(submitCalls.length, 1);

    controller.dispose();
  });

  it('surfaces CAS 409 conflicts and network errors instead of showing saved', async () => {
    const clock = createFakeClock();
    const statuses: AutosaveStatus[] = [];
    let callNum = 0;

    const controller = createTimedExamController({
      attemptId: 'att_err',
      examId: 'exam_err',
      initialVersion: 1,
      durationMinutes: 30,
      timeSpentSeconds: 0,
      deadlineAt: new Date(clock.now() + 600_000).toISOString(),
      questions: [{ id: 'q1' }],
      initialDrafts: {},
      nowFn: clock.now,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
      onCountdownTick: () => {},
      onSaveStatusChange: (s) => statuses.push(s),
      onSaveDraft: async () => {
        callNum += 1;
        if (callNum === 1) {
          throw new Error('Autosave conflict: client version 1 is stale (server version 2).');
        }
        throw new Error('Cannot reach ANVIL backend at http://127.0.0.1:8000.');
      },
      onSubmitAttempt: async () => ({}),
    });

    await controller.triggerAutosave();
    assert.equal(statuses[statuses.length - 1].status, 'error');
    assert.equal(isCasConflictError(new Error(statuses[statuses.length - 1].error)), true);

    await controller.triggerAutosave();
    assert.equal(statuses[statuses.length - 1].status, 'error');
    assert.match(statuses[statuses.length - 1].error || '', /Cannot reach ANVIL backend/);
    controller.dispose();
  });

  it('waits for in-flight autosave before running final submit without overlap', async () => {
    const clock = createFakeClock();
    const events: string[] = [];
    let releaseSave: (() => void) | undefined;

    const controller = createTimedExamController({
      attemptId: 'att_race',
      examId: 'exam_race',
      initialVersion: 3,
      durationMinutes: 30,
      timeSpentSeconds: 0,
      deadlineAt: new Date(clock.now() + 600_000).toISOString(),
      questions: [{ id: 'q1' }],
      initialDrafts: { q1: { text: 'v1', review: false } },
      nowFn: clock.now,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
      onCountdownTick: () => {},
      onSaveStatusChange: () => {},
      onSaveDraft: async () => {
        events.push('save_start');
        await new Promise<void>((r) => {
          releaseSave = r;
        });
        events.push('save_end');
        return { version: 4 };
      },
      onSubmitAttempt: async (payload) => {
        events.push(`submit:${payload.answers[0].typedAnswer}`);
        return { id: 'att_race', status: 'submitted' };
      },
    });

    const savePromise = controller.triggerAutosave();
    controller.updateDrafts({ q1: { text: 'latest_after_save_started', review: false } });
    const submitPromise = controller.submitFinal({ autoTriggered: false });

    await Promise.resolve();
    assert.deepEqual(events, ['save_start']);
    if (releaseSave) releaseSave();
    await Promise.all([savePromise, submitPromise]);
    assert.deepEqual(events, ['save_start', 'save_end', 'submit:latest_after_save_started']);
    assert.deepEqual(buildAnswerDraftPayload([{ id: 'q1' }], { q1: { text: 'x', review: true } }), [
      { questionId: 'q1', typedAnswer: 'x', isMarkedForReview: true },
    ]);
    controller.dispose();
  });
});

