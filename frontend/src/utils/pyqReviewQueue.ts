export function buildEditPatchWithoutAutoClear<T extends Record<string, unknown>>(
  patch: T,
): Omit<T, 'needsReview'> {
  const copy = { ...patch } as Record<string, unknown>;
  delete copy.needsReview;
  return copy as Omit<T, 'needsReview'>;
}

export interface ReviewFilterCandidate {
  id: string;
  needsReview?: boolean;
  extractionConfidence?: string;
  topicConfidence?: string;
}

export function filterReviewQuestions<T extends ReviewFilterCandidate>(
  items: T[],
  filter: 'all' | 'review',
  recentlyEditedIds?: Set<string>,
): T[] {
  if (filter !== 'review') return items;
  return items.filter(
    (item) =>
      Boolean(item.needsReview) ||
      item.extractionConfidence !== 'high' ||
      item.topicConfidence === 'low' ||
      Boolean(recentlyEditedIds?.has(item.id)),
  );
}

export function createSerializedWriteQueue() {
  let tail: Promise<void> = Promise.resolve();

  return {
    enqueue<T>(task: () => Promise<T>): Promise<T> {
      const next = tail.then(() => task());
      tail = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}
