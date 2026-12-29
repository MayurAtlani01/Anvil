import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  buildEditPatchWithoutAutoClear,
  createSerializedWriteQueue,
  filterReviewQuestions,
} from './pyqReviewQueue.ts';

test('BUG-015 editing question text keeps card visible under review filter until explicit mark reviewed', () => {
  const patch = buildEditPatchWithoutAutoClear({
    normalisedText: 'Updated question wording',
  });
  assert.equal('needsReview' in patch, false);

  const visible = filterReviewQuestions(
    [
      { id: 'q1', needsReview: true, extractionConfidence: 'low', topicConfidence: 'medium' },
      { id: 'q2', needsReview: false, extractionConfidence: 'high', topicConfidence: 'high' },
    ],
    'review',
    new Set(['q2']),
  );
  assert.deepEqual(
    visible.map((q) => q.id),
    ['q1', 'q2'],
  );
});

test('BUG-015 serialized storage queue preserves latest state even when first write resolves slower', async () => {
  let persisted = '';
  const queue = createSerializedWriteQueue();

  const slowFirst = queue.enqueue(async () => {
    await new Promise((r) => setTimeout(r, 40));
    persisted = 'v1-stale';
  });
  const fastSecond = queue.enqueue(async () => {
    await new Promise((r) => setTimeout(r, 5));
    persisted = 'v2-latest';
  });

  await Promise.all([slowFirst, fastSecond]);
  assert.equal(persisted, 'v2-latest');
});
