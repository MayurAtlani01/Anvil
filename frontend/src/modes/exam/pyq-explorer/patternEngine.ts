import {
  PyqConfidence,
  PyqExtractedQuestion,
  PyqMarksSummary,
  PyqPaperDocument,
  PyqPatternReport,
  PyqPatternStats,
  PyqQuestionType,
  PyqSimilarityGroup,
  PyqSyllabusCoverage,
  PyqTopicFrequencyRow,
  PyqYearTrendRow,
  SyllabusSubject,
} from '@/types';

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'in',
  'on',
  'to',
  'for',
  'with',
  'is',
  'are',
  'be',
  'by',
  'as',
  'that',
  'this',
  'from',
  'using',
  'between',
  'explain',
  'define',
  'discuss',
  'what',
  'why',
  'how',
  'describe',
  'write',
  'short',
  'note',
  'example',
  'suitable',
  'detail',
]);

function normalizeExactText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function significantKeywords(s: string): Set<string> {
  return new Set(
    normalizeExactText(s)
      .split(' ')
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function detectDeterministicSimilarityGroups(
  questions: PyqExtractedQuestion[],
  aiGroups: PyqSimilarityGroup[] = []
): PyqSimilarityGroup[] {
  const active = questions.filter((q) => !q.removed);
  const groups: PyqSimilarityGroup[] = [];
  const usedPairs = new Set<string>();

  const markPair = (a: string, b: string) => {
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
    usedPairs.add(pair);
  };
  const hasPair = (a: string, b: string) => {
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
    return usedPairs.has(pair);
  };

  // Preserve AI groups first (reviewable, with explicit AI source)
  for (const grp of aiGroups) {
    const validIds = grp.questionIds.filter((id) => active.some((q) => q.id === id));
    if (validIds.length >= 2) {
      groups.push({ ...grp, questionIds: validIds });
      for (let i = 0; i < validIds.length; i++) {
        for (let j = i + 1; j < validIds.length; j++) {
          markPair(validIds[i], validIds[j]);
        }
      }
    }
  }

  // 1. Exact normalised text duplicates across questions
  const byExact = new Map<string, PyqExtractedQuestion[]>();
  for (const q of active) {
    const key = normalizeExactText(q.normalisedText);
    if (!key) continue;
    const arr = byExact.get(key) || [];
    arr.push(q);
    byExact.set(key, arr);
  }

  for (const [, list] of byExact.entries()) {
    if (list.length >= 2) {
      const ids = list.map((q) => q.id);
      const alreadyGrouped = ids.every((id, idx) => idx === 0 || hasPair(ids[0], id));
      if (!alreadyGrouped) {
        groups.push({
          id: `det_exact_${groups.length + 1}`,
          conceptLabel: list[0].topic || list[0].normalisedText.slice(0, 60),
          matchKind: 'exact',
          rationale: `Exact wording match observed across ${list.length} question records.`,
          questionIds: ids,
          confidence: 'high',
          source: 'deterministic',
          reviewStatus: 'suggested',
        });
        for (let i = 0; i < ids.length; i++) {
          for (let j = i + 1; j < ids.length; j++) markPair(ids[i], ids[j]);
        }
      }
    }
  }

  // 2. Near-identical / paraphrase similarity via keyword overlap
  const kwCache = new Map<string, Set<string>>();
  for (const q of active) {
    kwCache.set(q.id, significantKeywords(q.normalisedText));
  }

  const visitedPara = new Set<string>();
  for (let i = 0; i < active.length; i++) {
    const base = active[i];
    if (visitedPara.has(base.id)) continue;
    const baseKw = kwCache.get(base.id)!;
    if (baseKw.size < 2) continue;

    const cluster: PyqExtractedQuestion[] = [base];
    for (let j = i + 1; j < active.length; j++) {
      const cand = active[j];
      if (hasPair(base.id, cand.id)) continue;
      const candKw = kwCache.get(cand.id)!;
      const sim = jaccardSimilarity(baseKw, candKw);
      if (sim >= 0.55) {
        cluster.push(cand);
      }
    }

    if (cluster.length >= 2) {
      cluster.forEach((c) => visitedPara.add(c.id));
      const ids = cluster.map((c) => c.id);
      const anyNewPair = ids.some((id, idx) => idx > 0 && !hasPair(ids[0], id));
      if (anyNewPair) {
        groups.push({
          id: `det_para_${groups.length + 1}`,
          conceptLabel: base.conceptTag || base.topic || 'Similar Question Pattern',
          matchKind: 'paraphrase',
          rationale: 'High keyword overlap across differently worded questions testing the same idea.',
          questionIds: ids,
          confidence: 'medium',
          source: 'deterministic',
          reviewStatus: 'suggested',
        });
        for (let x = 0; x < ids.length; x++) {
          for (let y = x + 1; y < ids.length; y++) markPair(ids[x], ids[y]);
        }
      }
    }
  }

  // 3. Shared concept/topic grouping across multiple papers
  const byConcept = new Map<string, PyqExtractedQuestion[]>();
  for (const q of active) {
    const concept = (q.conceptTag || q.topic || '').trim();
    if (!concept || concept === 'Unclassified' || concept === 'General / Unmapped') continue;
    const key = concept.toLowerCase();
    const list = byConcept.get(key) || [];
    list.push(q);
    byConcept.set(key, list);
  }

  for (const [, list] of byConcept.entries()) {
    if (list.length < 2) continue;
    const ids = list.map((q) => q.id);
    const hasUncoveredPair = ids.some((a, i) =>
      ids.slice(i + 1).some((b) => !hasPair(a, b))
    );
    if (!hasUncoveredPair) continue;

    const distinctPapers = new Set(list.map((q) => q.sourceDocId)).size;
    groups.push({
      id: `det_concept_${groups.length + 1}`,
      conceptLabel: list[0].conceptTag || list[0].topic,
      matchKind: 'shared_concept',
      rationale: `${list.length} distinct questions related to "${list[0].conceptTag || list[0].topic}" across ${distinctPapers} paper(s).`,
      questionIds: ids,
      confidence: distinctPapers >= 2 ? 'high' : 'medium',
      source: 'deterministic',
      reviewStatus: 'suggested',
    });
  }

  return groups;
}

export function buildPyqPatternReport(input: {
  id: string;
  title: string;
  subjectName: string;
  createdAt?: string;
  aiAnalysisStatus: PyqPatternReport['aiAnalysisStatus'];
  aiNotice?: string;
  documents: PyqPaperDocument[];
  questions: PyqExtractedQuestion[];
  similarityGroups: PyqSimilarityGroup[];
  syllabusSubjects: SyllabusSubject[];
}): PyqPatternReport {
  const now = new Date().toISOString();
  const activeQuestions = input.questions.filter((q) => !q.removed);
  const processedDocs = input.documents.filter((d) => d.status === 'extracted');
  const totalProcessedPapers = Math.max(
    processedDocs.length,
    new Set(activeQuestions.map((q) => q.sourceDocId)).size
  );

  // Deduplicated unique question wording count
  const uniqueStems = new Set(
    activeQuestions.map((q) => normalizeExactText(q.normalisedText))
  );
  const distinctTopics = new Set(
    activeQuestions
      .map((q) => q.topic.trim())
      .filter((t) => t && t !== 'Unclassified')
  );

  const questionsWithMarks = activeQuestions.filter(
    (q) => typeof q.marks === 'number' && q.marks > 0
  );
  const questionsNeedingReview = activeQuestions.filter(
    (q) =>
      q.needsReview ||
      q.extractionConfidence === 'low' ||
      q.topicConfidence === 'low' ||
      q.topic === 'Unclassified' ||
      q.topic === 'General / Unmapped'
  );

  // Topic Frequencies (strictly distinguishing question count vs distinct papers)
  const topicBuckets = new Map<
    string,
    {
      topic: string;
      chapterId?: string;
      chapterTitle?: string;
      questionIds: string[];
      paperIds: Set<string>;
      totalMarks: number;
    }
  >();

  for (const q of activeQuestions) {
    const label = q.topic?.trim() || 'General / Unmapped';
    const key = label.toLowerCase();
    const bucket = topicBuckets.get(key) || {
      topic: label,
      chapterId: q.chapterId,
      chapterTitle: q.chapterTitle,
      questionIds: [],
      paperIds: new Set<string>(),
      totalMarks: 0,
    };
    bucket.questionIds.push(q.id);
    bucket.paperIds.add(q.sourceDocId);
    if (typeof q.marks === 'number' && q.marks > 0) {
      bucket.totalMarks += q.marks;
    }
    if (!bucket.chapterId && q.chapterId) bucket.chapterId = q.chapterId;
    if (!bucket.chapterTitle && q.chapterTitle) bucket.chapterTitle = q.chapterTitle;
    topicBuckets.set(key, bucket);
  }

  const topicFrequencies: PyqTopicFrequencyRow[] = Array.from(topicBuckets.values())
    .map((b) => ({
      topic: b.topic,
      chapterId: b.chapterId,
      chapterTitle: b.chapterTitle,
      questionCount: b.questionIds.length,
      distinctPaperCount: b.paperIds.size,
      paperFrequencyPct:
        totalProcessedPapers > 0
          ? Math.round((b.paperIds.size / totalProcessedPapers) * 100)
          : 0,
      totalMarksObserved: b.totalMarks,
      questionIds: b.questionIds,
    }))
    .sort((a, b) => b.distinctPaperCount - a.distinctPaperCount || b.questionCount - a.questionCount);

  // Year-wise Trend Matrix (only verified years; unknown separated cleanly)
  const yearSet = new Set<number>();
  let hasUnknownYear = false;
  for (const q of activeQuestions) {
    if (typeof q.examYear === 'number' && Number.isInteger(q.examYear)) {
      yearSet.add(q.examYear);
    } else {
      hasUnknownYear = true;
    }
  }
  const years = Array.from(yearSet).sort((a, b) => a - b);

  const yearRows: PyqYearTrendRow[] = topicFrequencies.map((tf) => {
    const yearCounts: Record<string, number> = {};
    years.forEach((y) => {
      yearCounts[String(y)] = 0;
    });
    if (hasUnknownYear) yearCounts['Unknown'] = 0;

    for (const qid of tf.questionIds) {
      const q = activeQuestions.find((item) => item.id === qid);
      if (!q) continue;
      const yKey =
        typeof q.examYear === 'number' && Number.isInteger(q.examYear)
          ? String(q.examYear)
          : 'Unknown';
      yearCounts[yKey] = (yearCounts[yKey] || 0) + 1;
    }
    return {
      topic: tf.topic,
      yearCounts,
      total: tf.questionCount,
    };
  });

  // Explicit Marks Distribution (never invented!)
  const marksByTopicMap = new Map<string, { totalMarks: number; count: number }>();
  const marksByChapterMap = new Map<string, { totalMarks: number; count: number }>();
  const marksByTypeMap = new Map<PyqQuestionType, { totalMarks: number; count: number }>();
  let totalObservedMarks = 0;
  let shortCount = 0;
  let longCount = 0;

  for (const q of questionsWithMarks) {
    const m = q.marks as number;
    totalObservedMarks += m;
    if (m <= 4) shortCount++;
    else longCount++;

    const tKey = q.topic || 'General / Unmapped';
    const tEntry = marksByTopicMap.get(tKey) || { totalMarks: 0, count: 0 };
    tEntry.totalMarks += m;
    tEntry.count++;
    marksByTopicMap.set(tKey, tEntry);

    if (q.chapterTitle) {
      const cEntry = marksByChapterMap.get(q.chapterTitle) || { totalMarks: 0, count: 0 };
      cEntry.totalMarks += m;
      cEntry.count++;
      marksByChapterMap.set(q.chapterTitle, cEntry);
    }

    const typeEntry = marksByTypeMap.get(q.questionType) || { totalMarks: 0, count: 0 };
    typeEntry.totalMarks += m;
    typeEntry.count++;
    marksByTypeMap.set(q.questionType, typeEntry);
  }

  const marksSummary: PyqMarksSummary = {
    questionsWithMarks: questionsWithMarks.length,
    questionsWithoutMarks: activeQuestions.length - questionsWithMarks.length,
    totalObservedMarks,
    shortCount,
    longCount,
    byTopic: Array.from(marksByTopicMap.entries())
      .map(([topic, v]) => ({ topic, ...v }))
      .sort((a, b) => b.totalMarks - a.totalMarks),
    byChapter: Array.from(marksByChapterMap.entries())
      .map(([chapterTitle, v]) => ({ chapterTitle, ...v }))
      .sort((a, b) => b.totalMarks - a.totalMarks),
    byType: Array.from(marksByTypeMap.entries())
      .map(([questionType, v]) => ({ questionType, ...v }))
      .sort((a, b) => b.totalMarks - a.totalMarks),
  };

  // Pattern Stats (Command Words + Question Types)
  const cmdCount = new Map<string, number>();
  const typeCount = new Map<PyqQuestionType, number>();
  let theoryCount = 0;
  let numericalCount = 0;
  let derivationCount = 0;
  let constructionCount = 0;
  let comparisonCount = 0;
  let multiPartCount = 0;

  for (const q of activeQuestions) {
    if (q.commandWord) {
      cmdCount.set(q.commandWord, (cmdCount.get(q.commandWord) || 0) + 1);
    }
    typeCount.set(q.questionType, (typeCount.get(q.questionType) || 0) + 1);
    if (q.questionType === 'Theory' || q.questionType === 'Short answer' || q.questionType === 'Long answer') {
      theoryCount++;
    } else if (q.questionType === 'Numerical') {
      numericalCount++;
    } else if (q.questionType === 'Derivation') {
      derivationCount++;
    } else if (q.questionType === 'Construction') {
      constructionCount++;
    } else if (q.questionType === 'Comparison') {
      comparisonCount++;
    }
    if (q.hasSubQuestions) multiPartCount++;
  }

  const patternStats: PyqPatternStats = {
    commandWords: Array.from(cmdCount.entries())
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count),
    questionTypes: Array.from(typeCount.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count),
    theoryCount,
    numericalCount,
    derivationCount,
    constructionCount,
    comparisonCount,
    multiPartCount,
  };

  // Syllabus Coverage Comparison (Read-only against existing Syllabus Tracker)
  const syllabusCoverage: PyqSyllabusCoverage = {
    hasSyllabus: input.syllabusSubjects.length > 0,
    coveredTopics: [],
    uncoveredTopics: [],
    unmappedChapters: [],
    unmatchedQuestionIds: [],
  };

  if (input.syllabusSubjects.length > 0) {
    const matchedSubjectIds = new Set(
      activeQuestions.map((q) => q.subjectId).filter((s): s is string => Boolean(s))
    );
    const subjectsToCompare =
      matchedSubjectIds.size > 0
        ? input.syllabusSubjects.filter((s) => matchedSubjectIds.has(s.id))
        : input.syllabusSubjects;

    for (const sub of subjectsToCompare) {
      for (const ch of sub.chapters) {
        let chapterHits = 0;
        for (const top of ch.topics) {
          const tNorm = top.title.toLowerCase().trim();
          const matchingQs = activeQuestions.filter(
            (q) =>
              q.chapterId === ch.id &&
              (q.topic.toLowerCase().includes(tNorm) ||
                q.normalisedText.toLowerCase().includes(tNorm) ||
                tNorm.includes(q.topic.toLowerCase()))
          );
          if (matchingQs.length > 0) {
            chapterHits += matchingQs.length;
            syllabusCoverage.coveredTopics.push({
              subjectId: sub.id,
              subjectName: sub.name,
              chapterId: ch.id,
              chapterTitle: ch.title,
              topicTitle: top.title,
              questionCount: matchingQs.length,
              distinctPaperCount: new Set(matchingQs.map((m) => m.sourceDocId)).size,
            });
          } else {
            syllabusCoverage.uncoveredTopics.push({
              subjectId: sub.id,
              subjectName: sub.name,
              chapterId: ch.id,
              chapterTitle: ch.title,
              topicTitle: top.title,
            });
          }
        }
        const directChapterHits = activeQuestions.filter((q) => q.chapterId === ch.id).length;
        if (chapterHits === 0 && directChapterHits === 0) {
          syllabusCoverage.unmappedChapters.push({
            subjectName: sub.name,
            chapterTitle: ch.title,
          });
        }
      }
    }

    syllabusCoverage.unmatchedQuestionIds = activeQuestions
      .filter((q) => !q.chapterId)
      .map((q) => q.id);
  } else {
    syllabusCoverage.unmatchedQuestionIds = activeQuestions.map((q) => q.id);
  }

  return {
    id: input.id,
    title: input.title,
    subjectName: input.subjectName || 'Exam Analysis',
    createdAt: input.createdAt || now,
    updatedAt: now,
    aiAnalysisStatus: input.aiAnalysisStatus,
    aiNotice: input.aiNotice,
    documents: input.documents,
    questions: input.questions,
    similarityGroups: input.similarityGroups,
    summary: {
      papersUploaded: input.documents.length,
      papersProcessed: processedDocs.length,
      papersSkippedOrFailed: input.documents.length - processedDocs.length,
      totalExtractedQuestions: activeQuestions.length,
      uniqueQuestions: uniqueStems.size,
      topicsIdentified: distinctTopics.size,
      questionsWithMarks: questionsWithMarks.length,
      questionsNeedingReview: questionsNeedingReview.length,
    },
    topicFrequencies,
    yearTrends: {
      years,
      hasUnknownYear,
      rows: yearRows,
    },
    marksSummary,
    patternStats,
    syllabusCoverage,
  };
}

function escapeCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildPyqCsvExport(report: PyqPatternReport): string {
  const headers = [
    'Question ID',
    'Source Paper',
    'Page Number',
    'Year',
    'Subject',
    'Chapter',
    'Topic',
    'Marks',
    'Question Type',
    'Command Word',
    'Extraction Confidence',
    'Topic Confidence',
    'Normalised Question',
    'Original Question',
  ];

  const active = report.questions.filter((q) => !q.removed);
  const rows = active.map((q) =>
    [
      q.id,
      q.sourceFilename,
      q.pageNumber,
      q.examYear ?? 'Unknown',
      q.subjectName || report.subjectName,
      q.chapterTitle || '',
      q.topic,
      q.marks ?? '',
      q.questionType,
      q.commandWord || '',
      q.extractionConfidence,
      q.topicConfidence,
      q.normalisedText,
      q.originalText,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\r\n');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPrintablePyqReportHtml(report: PyqPatternReport): string {
  const active = report.questions.filter((q) => !q.removed);
  const freqRows = report.topicFrequencies
    .slice(0, 25)
    .map(
      (tf) =>
        `<tr><td>${escapeHtml(tf.topic)}</td><td>${tf.questionCount}</td><td>${tf.distinctPaperCount} (${tf.paperFrequencyPct}%)</td><td>${tf.totalMarksObserved || '—'}</td></tr>`
    )
    .join('');

  const qRows = active
    .map(
      (q, i) =>
        `<tr><td>${i + 1}</td><td>${escapeHtml(q.sourceFilename)} (p.${q.pageNumber})</td><td>${q.examYear ?? 'Unknown'}</td><td>${escapeHtml(q.topic)}</td><td>${q.marks ?? '—'}</td><td>${escapeHtml(q.questionType)}</td><td>${escapeHtml(q.originalText)}</td></tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(report.title)} — ANVIL PYQ Pattern Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #111827; margin: 28px; line-height: 1.45; }
  h1, h2 { margin-bottom: 6px; }
  .meta { color: #4B5563; font-size: 13px; margin-bottom: 18px; }
  .disclaimer { background: #FEF3C7; border: 1px solid #F59E0B; padding: 10px 14px; border-radius: 6px; font-size: 12px; margin-bottom: 18px; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
  .card { border: 1px solid #E5E7EB; border-radius: 8px; padding: 10px; }
  .val { font-size: 20px; font-weight: 700; }
  .lbl { font-size: 11px; color: #6B7280; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 22px; font-size: 12px; }
  th, td { border: 1px solid #D1D5DB; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #F3F4F6; font-weight: 600; }
</style>
</head>
<body>
  <h1>${escapeHtml(report.title)}</h1>
  <div class="meta">Subject: ${escapeHtml(report.subjectName)} • Generated: ${new Date(report.updatedAt).toLocaleString()}</div>
  <div class="disclaimer">Historical coverage note: Metrics below describe patterns observed in the uploaded sample papers only. Topics without uploaded questions are not necessarily low-priority in actual exams.</div>
  <div class="grid">
    <div class="card"><div class="val">${report.summary.papersProcessed}/${report.summary.papersUploaded}</div><div class="lbl">Papers Processed</div></div>
    <div class="card"><div class="val">${report.summary.totalExtractedQuestions}</div><div class="lbl">Extracted Questions</div></div>
    <div class="card"><div class="val">${report.summary.topicsIdentified}</div><div class="lbl">Topics Identified</div></div>
    <div class="card"><div class="val">${report.marksSummary.totalObservedMarks}</div><div class="lbl">Explicit Marks Total</div></div>
  </div>
  <h2>Topic & Chapter Frequency</h2>
  <table><thead><tr><th>Topic</th><th>Questions</th><th>Papers Appeared</th><th>Observed Marks</th></tr></thead><tbody>${freqRows}</tbody></table>
  <h2>Extracted Questions & Sources</h2>
  <table><thead><tr><th>#</th><th>Source PDF</th><th>Year</th><th>Topic</th><th>Marks</th><th>Type</th><th>Original Question</th></tr></thead><tbody>${qRows}</tbody></table>
</body>
</html>`;
}
