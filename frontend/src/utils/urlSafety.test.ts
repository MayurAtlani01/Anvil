import assert from 'node:assert/strict';
import { test } from 'vitest';
import { normalizeHttpUrl, savedPageUrl, urlsMatchExact } from './urlSafety.ts';

test('BUG-010 normalizes valid http/https URLs and strips query and fragment', () => {
  assert.equal(normalizeHttpUrl('https://Example.COM/path/to/page/?utm=1#sec'), 'https://example.com/path/to/page');
  assert.equal(normalizeHttpUrl('http://localhost:3000/'), 'http://localhost:3000/');
  assert.equal(urlsMatchExact('https://docs.site.io/guide/?v=2', 'https://docs.site.io/guide/#intro'), true);
  assert.equal(urlsMatchExact('https://docs.site.io/guide', 'https://docs.site.io/guide/sub'), false);
});

test('BUG-010 rejects empty, relative, query-only, fragment-only, and dangerous schemes', () => {
  for (const bad of ['', '   ', '?a=1', '#section', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://files.net/a', 'chrome://extensions', '/local/path']) {
    assert.throws(() => normalizeHttpUrl(bad));
    assert.equal(urlsMatchExact(bad, 'https://example.com/a'), false);
  }
});

test('a saved address still opens the same page', () => {
  assert.equal(savedPageUrl('https://www.youtube.com/watch?v=abc#t=10'), 'https://www.youtube.com/watch?v=abc');
  assert.equal(savedPageUrl('https://book.io/#/chapter/2'), 'https://book.io/#/chapter/2');
  assert.throws(() => savedPageUrl('javascript:alert(1)'));
});
