import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  canonicalizeRoundId,
  formatScoreLabel,
  getDefaultLaunchTrackId,
  readResumeFileContent,
  validateResumeFile,
} from './interviewHelpers.ts';

test('BUG-011 canonicalizes frontend and backend interview track IDs consistently', () => {
  assert.equal(canonicalizeRoundId('round-system-design'), 'round-system_design');
  assert.equal(canonicalizeRoundId('round-tech-depth'), 'round-technical');
  assert.equal(canonicalizeRoundId('round-behavioral'), 'round-hr');
  assert.equal(canonicalizeRoundId('round-dsa'), 'round-dsa');
});

test('BUG-011 selects real recommended track for Launch Track instead of hardcoding round-dsa', () => {
  assert.equal(getDefaultLaunchTrackId(['round-system-design', 'round-dsa']), 'round-system_design');
  assert.equal(getDefaultLaunchTrackId([]), 'round-dsa');
});

test('BUG-011 preserves zero/null scores honestly without fabricating 85 or 88', () => {
  assert.equal(formatScoreLabel(0), '0%');
  assert.equal(formatScoreLabel(null), 'Unavailable');
  assert.equal(formatScoreLabel(undefined), 'Unavailable');
  assert.equal(formatScoreLabel(72), '72%');
});

test('BUG-011 validates resume uploads and extracts readable text without sending empty string', async () => {
  assert.equal(validateResumeFile({ name: 'cv.exe', size: 100 }).valid, false);
  assert.equal(validateResumeFile({ name: 'cv.pdf', size: 0 }).valid, false);
  assert.equal(validateResumeFile({ name: 'cv.pdf', size: 1024 }).valid, true);
  assert.equal(validateResumeFile({ name: 'cv.txt', size: 100 }).valid, true);

  const fakeTxtFile = {
    name: 'resume.txt',
    size: 42,
    async text() {
      return 'Alice Dev\nTypeScript React Node PostgreSQL';
    },
    async arrayBuffer() {
      return new TextEncoder().encode('Alice Dev\nTypeScript React Node PostgreSQL').buffer;
    },
  };
  const payload = await readResumeFileContent(fakeTxtFile as unknown as File);
  assert.equal(payload.kind, 'text');
  assert.match(payload.text, /PostgreSQL/);
});
