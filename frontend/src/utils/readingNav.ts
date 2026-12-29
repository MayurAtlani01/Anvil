export type ReadingSectionId = 'summary' | 'notes' | 'bookmarks' | 'flashcards' | 'review';

export const DEFAULT_READING_SECTION: ReadingSectionId = 'summary';

const VALID_READING_SECTIONS = new Set<ReadingSectionId>([
  'summary',
  'notes',
  'bookmarks',
  'flashcards',
  'review',
]);

export function resolveReadingSection(subView?: string | null): ReadingSectionId {
  const clean = (subView || '').trim().toLowerCase() as ReadingSectionId;
  if (VALID_READING_SECTIONS.has(clean)) {
    return clean;
  }
  return DEFAULT_READING_SECTION;
}

export function resolveReadingToolbarActionTarget(action: string): ReadingSectionId {
  const normalized = (action || '').trim().toLowerCase();
  if (normalized === 'annotate' || normalized === 'note' || normalized === 'notes') {
    return 'notes';
  }
  if (normalized === 'bookmark' || normalized === 'bookmarks') {
    return 'bookmarks';
  }
  if (normalized === 'flashcard' || normalized === 'flashcards') {
    return 'flashcards';
  }
  if (normalized === 'review') {
    return 'review';
  }
  return 'summary';
}
