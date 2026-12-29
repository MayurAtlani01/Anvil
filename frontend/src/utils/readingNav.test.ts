import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  DEFAULT_READING_SECTION,
  resolveReadingSection,
  resolveReadingToolbarActionTarget,
} from './readingNav.ts';

test('BUG-013 resolves every Reading Mode section deterministically and maps context actions', () => {
  assert.equal(DEFAULT_READING_SECTION, 'summary');
  assert.equal(resolveReadingSection('notes'), 'notes');
  assert.equal(resolveReadingSection('bookmarks'), 'bookmarks');
  assert.equal(resolveReadingSection('flashcards'), 'flashcards');
  assert.equal(resolveReadingSection('review'), 'review');
  assert.equal(resolveReadingSection('summary'), 'summary');
  assert.equal(resolveReadingSection('unknown-subview'), 'summary');

  assert.equal(resolveReadingToolbarActionTarget('annotate'), 'notes');
  assert.equal(resolveReadingToolbarActionTarget('bookmark'), 'bookmarks');
  assert.equal(resolveReadingToolbarActionTarget('flashcard'), 'flashcards');
  assert.equal(resolveReadingToolbarActionTarget('summarize'), 'summary');
  assert.equal(resolveReadingToolbarActionTarget('explain'), 'summary');
});
