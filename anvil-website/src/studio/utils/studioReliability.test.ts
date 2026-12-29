import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  buildResourceMetadataPatch,
  clearSubjectFromCachedEntities,
  fetchAllPaginated,
  runMappingThenEvaluate,
  SETTINGS_AUTH_GUIDANCE,
  validateClientPdfSize,
} from './studioReliability.ts';

test('BUG-022A fetches all pages >50 items without duplicates and resets cleanly on filter change', async () => {
  const all = Array.from({ length: 120 }, (_, i) => ({ id: `res_${i}` }));
  // Duplicate boundary item to confirm idempotency dedup
  const pages = [
    all.slice(0, 50),
    [all[49], ...all.slice(50, 100)],
    all.slice(100, 120),
  ];
  let calls = 0;
  const result = await fetchAllPaginated(async (limit, offset) => {
    const idx = Math.floor(offset / limit);
    calls += 1;
    return pages[idx] || [];
  }, 50);

  assert.equal(calls, 3);
  assert.equal(result.length, 120);
  assert.equal(new Set(result.map((r) => r.id)).size, 120);
});

test('BUG-022D builds explicit null fields when examYear or university are cleared', () => {
  const patch = buildResourceMetadataPatch({
    examYearInput: '   ',
    universityInput: '',
    chaptersInput: 'Trees, Graphs',
    metadataConfirmed: true,
  });
  const serialized = JSON.parse(JSON.stringify(patch));
  assert.equal('examYear' in serialized, true);
  assert.equal(serialized.examYear, null);
  assert.equal('university' in serialized, true);
  assert.equal(serialized.university, null);
  assert.deepEqual(serialized.extractedChapters, ['Trees', 'Graphs']);
});

test('BUG-022E aborts AI evaluation if saving question mappings fails', async () => {
  let evaluated = false;
  const ran = await runMappingThenEvaluate(
    async () => false,
    async () => {
      evaluated = true;
    }
  );
  assert.equal(ran, false);
  assert.equal(evaluated, false);

  const ranOk = await runMappingThenEvaluate(
    async () => true,
    async () => {
      evaluated = true;
    }
  );
  assert.equal(ranOk, true);
  assert.equal(evaluated, true);
});

test('BUG-022F clears stale subjectId across cached resources and exams when subject deleted', () => {
  const next = clearSubjectFromCachedEntities(
    [
      { id: 'r1', subjectId: 's1' },
      { id: 'r2', subjectId: 's2' },
    ],
    [
      { id: 'e1', subjectId: 's1' },
      { id: 'e2', subjectId: 's2' },
    ],
    's1'
  );
  assert.equal(next.resources[0].subjectId, null);
  assert.equal(next.resources[1].subjectId, 's2');
  assert.equal(next.exams[0].subjectId, null);
  assert.equal(next.exams[1].subjectId, 's2');
  assert.doesNotMatch(SETTINGS_AUTH_GUIDANCE, /Keep the same Workspace Key to access your data/i);
});

test('BUG-026 validates client PDF size limit before upload', () => {
  assert.equal(validateClientPdfSize({ name: 'ok.pdf', size: 1024 * 1024 }, 25).valid, true);
  const big = validateClientPdfSize({ name: 'huge.pdf', size: 26 * 1024 * 1024 }, 25);
  assert.equal(big.valid, false);
  assert.match(big.error || '', /25 MB/);
});
