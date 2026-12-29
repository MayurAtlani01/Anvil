import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  buildLocalDateKey,
  chunkQuestionsForPyqAnalysis,
  createLatestRequestGuard,
  HIGHLIGHT_COLOR_BG_MAP,
  isStorageQuotaError,
  mergeServerAndLocalFlashcards,
  selectDueFlashcardsForDeck,
  traversePdfPageObjectIds,
} from './sprint4Helpers.ts';

test('BUG-023 respects server deletions and prefers server SM-2 values during flashcard sync', () => {
  const local = [
    { id: 'srv-deleted', deckId: 'd1', nextReviewDate: '2026-01-01T00:00:00Z', interval: 1, repetition: 0, easeFactor: 2.5 },
    { id: 'srv-1', deckId: 'd1', nextReviewDate: '2026-01-01T00:00:00Z', interval: 1, repetition: 0, easeFactor: 2.5 },
    { id: 'local-offline-1', deckId: 'd1', nextReviewDate: '2026-01-01T00:00:00Z', interval: 1, repetition: 0, easeFactor: 2.5 },
  ];
  const server = [
    { id: 'srv-1', deckId: 'd1', nextReviewDate: '2026-02-01T00:00:00Z', interval: 6, repetition: 2, easeFactor: 2.6 },
  ];

  const merged = mergeServerAndLocalFlashcards(server, local, new Set(['local-offline-1']));
  assert.deepEqual(
    merged.map((c) => c.id).sort(),
    ['local-offline-1', 'srv-1']
  );
  assert.equal(merged.find((c) => c.id === 'srv-1')?.interval, 6);
});

test('BUG-023 filters review queue strictly by deckId and due date', () => {
  const cards = [
    { id: 'c1', deckId: 'deck-a', nextReviewDate: '2026-01-01T00:00:00Z' },
    { id: 'c2', deckId: 'deck-b', nextReviewDate: '2026-01-01T00:00:00Z' },
    { id: 'c3', deckId: 'deck-a', nextReviewDate: '2099-01-01T00:00:00Z' },
  ];
  const dueDeckA = selectDueFlashcardsForDeck(cards, 'deck-a', '2026-06-01T00:00:00Z');
  assert.deepEqual(
    dueDeckA.map((c) => c.id),
    ['c1']
  );
  const emptyDeck = selectDueFlashcardsForDeck(cards, 'deck-empty', '2026-06-01T00:00:00Z');
  assert.equal(emptyDeck.length, 0);
});

test('BUG-024 includes purple/pink highlight colors, latest-request guard, and quota error detection', () => {
  assert.ok(HIGHLIGHT_COLOR_BG_MAP.purple);
  assert.ok(HIGHLIGHT_COLOR_BG_MAP.pink);

  const guard = createLatestRequestGuard();
  const req1 = guard.nextToken();
  const req2 = guard.nextToken();
  assert.equal(guard.isLatest(req1), false);
  assert.equal(guard.isLatest(req2), true);

  assert.equal(isStorageQuotaError('QUOTA_BYTES quota exceeded'), true);
  assert.equal(isStorageQuotaError('QuotaExceededError: storage full'), true);
  assert.equal(isStorageQuotaError('Random network timeout'), false);
});

test('BUG-025 uses local timezone date key, chunks PYQs >200 without truncation, and traverses PDF /Pages tree', () => {
  const localMorning = new Date(2026, 4, 15, 0, 5, 0);
  assert.equal(buildLocalDateKey(localMorning), '2026-05-15');

  const many = Array.from({ length: 450 }, (_, i) => ({ id: `q_${i}` }));
  const { batches, truncatedCount } = chunkQuestionsForPyqAnalysis(many, 200, 600);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 200);
  assert.equal(batches[2].length, 50);
  assert.equal(truncatedCount, 0);

  // Page 2 declared before Page 1 in /Kids array [7 0 R 4 0 R], out-of-order object IDs
  const objects = new Map<number, string>([
    [1, '<< /Type /Catalog /Pages 2 0 R >>'],
    [2, '<< /Type /Pages /Kids [7 0 R 4 0 R] /Count 2 >>'],
    [4, '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>'],
    [7, '<< /Type /Page /Parent 2 0 R /Contents 8 0 R >>'],
  ]);
  assert.deepEqual(traversePdfPageObjectIds(objects), [7, 4]);
});
