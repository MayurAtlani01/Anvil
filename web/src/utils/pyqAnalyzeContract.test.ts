import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPyqAnalyzePayload,
  getPyqDocumentStatusBadge,
} from './pyqAnalyzeContract.ts';

describe('BUG-002 Web PYQ Explorer API Contract', () => {
  it('transforms extracted web questions + subjects into exact backend PyqPatternAnalyzeRequest shape', () => {
    const payload = buildPyqAnalyzePayload({
      subjectName: 'Operating Systems',
      syllabusSubjects: [
        {
          id: 'sub_os',
          name: 'Operating Systems',
          chapters: [
            { id: 'ch_1', title: 'Deadlocks', topics: ['Banker Algorithm', 'Coffman Conditions'] },
          ],
        },
      ],
      questions: [
        {
          id: 'q_1',
          sourceDocId: 'doc_1',
          sourceFilename: 'OS_2024.pdf',
          pageNumber: 2,
          questionNumber: '1(a)',
          originalText: '  Explain the four Coffman conditions for deadlock.  ',
          normalisedText: 'Explain the four Coffman conditions for deadlock.',
          examYear: 2024,
          marks: 8,
          commandWord: 'Explain',
        },
      ],
    });

    assert.equal(payload.subjectHint, 'Operating Systems');
    assert.equal(payload.syllabusSubjects.length, 1);
    assert.equal(payload.syllabusSubjects[0].id, 'sub_os');
    assert.equal(payload.questions.length, 1);
    assert.deepEqual(payload.questions[0], {
      id: 'q_1',
      text: 'Explain the four Coffman conditions for deadlock.',
      examYear: 2024,
      marks: 8,
    });
    // Ensure disallowed legacy mismatch keys are absent
    assert.equal('originalText' in payload.questions[0], false);
    assert.equal('syllabusChapters' in payload, false);
  });

  it('skips empty or sub-5-char fragments and clamps invalid out-of-range year/marks cleanly', () => {
    const payload = buildPyqAnalyzePayload({
      subjectName: '   ',
      questions: [
        {
          id: 'too_short',
          sourceDocId: 'd1',
          sourceFilename: 'f.pdf',
          pageNumber: 1,
          originalText: 'Q1.',
        },
        {
          id: 'valid_q',
          sourceDocId: 'd1',
          sourceFilename: 'f.pdf',
          pageNumber: 1,
          questionNumber: '2',
          originalText: 'Define paging and virtual address translation.',
          examYear: 1800,
          marks: 500,
        },
      ],
    });

    assert.equal(payload.subjectHint, undefined);
    assert.deepEqual(payload.syllabusSubjects, []);
    assert.equal(payload.questions.length, 1);
    assert.deepEqual(payload.questions[0], {
      id: 'valid_q',
      text: 'Define paging and virtual address translation.',
      examYear: undefined,
      marks: undefined,
    });
  });

  it('preserves encrypted and error extraction statuses distinctly from scanned PDFs', () => {
    const enc = getPyqDocumentStatusBadge({
      filename: 'locked.pdf',
      status: 'encrypted',
      error: 'PDF is password-protected.',
      pageCount: 0,
      pages: [],
      metadataHints: {},
      questions: [],
    });
    assert.equal(enc.tone, 'error');
    assert.match(enc.label, /encrypted/i);

    const scanned = getPyqDocumentStatusBadge({
      filename: 'scan.pdf',
      status: 'scanned',
      pageCount: 3,
      pages: [],
      metadataHints: {},
      questions: [],
    });
    assert.equal(scanned.tone, 'warn');
    assert.match(scanned.label, /scanned/i);

    const ok = getPyqDocumentStatusBadge({
      filename: 'good.pdf',
      status: 'extracted',
      pageCount: 2,
      pages: [],
      metadataHints: {},
      questions: [
        {
          id: 'q1',
          sourceDocId: 'd1',
          sourceFilename: 'good.pdf',
          pageNumber: 1,
          originalText: 'Explain semaphore.',
        },
      ],
    });
    assert.equal(ok.tone, 'ok');
    assert.match(ok.label, /1 Qs extracted/);
  });
});
