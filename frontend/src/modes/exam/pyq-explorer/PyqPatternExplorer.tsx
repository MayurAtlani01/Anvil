import React, { useEffect, useRef, useState } from 'react';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
import {
  ExamBankQuestion,
  PyqExtractedQuestion,
  PyqPaperDocument,
  PyqPaperMetadata,
  PyqPatternReport,
  PyqPatternReportMeta,
} from '@/types';
import {
  ExamAIError,
  analyzePyqPatternsWithAi,
  extractPyqPdfViaBackend,
} from '@/services/api/examAi';
import {
  MAX_CLIENT_PDF_BYTES,
  MAX_TOTAL_BATCH_BYTES,
  extractPdfPagesInBrowser,
} from './pdfClientExtractor';
import {
  extractPaperMetadataHints,
  mapQuestionsToSyllabus,
  parseQuestionsLocally,
} from './questionParser';
import {
  buildPyqPatternReport,
  detectDeterministicSimilarityGroups,
} from './patternEngine';
import {
  clearAllPyqPatternReports,
  deletePyqPatternReport,
  getPyqPatternReport,
  listPyqReportMeta,
  savePyqPatternReport,
} from './pyqPatternStorage';
import { PdfUploadStage, StagedPdfEntry } from './PdfUploadStage';
import { QuestionReviewStage } from './QuestionReviewStage';
import { PatternReportView } from './PatternReportView';

interface PyqPatternExplorerProps {
  searchQuery: string;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
}

type ExplorerViewStage = 'upload' | 'review' | 'report';

export const PyqPatternExplorer: React.FC<PyqPatternExplorerProps> = ({
  searchQuery,
  isDark,
  accentColor,
  contrastText,
}) => {
  const { syllabusSubjects, questionBank, addBankQuestion } = useExamStore();
  const { addToast } = useToastStore();

  const [stage, setStage] = useState<ExplorerViewStage>('upload');
  const [stagedFiles, setStagedFiles] = useState<StagedPdfEntry[]>([]);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressMessage, setProgressMessage] = useState('');
  const [reportHistory, setReportHistory] = useState<PyqPatternReportMeta[]>([]);
  const [activeReport, setActiveReport] = useState<PyqPatternReport | null>(null);

  const cancelledRef = useRef(false);

  const refreshHistory = async () => {
    const list = await listPyqReportMeta();
    setReportHistory(list);
  };

  useEffect(() => {
    refreshHistory();
  }, []);

  const handleAddFiles = (incoming: File[]) => {
    setBatchError(null);
    const errors: string[] = [];
    const additions: StagedPdfEntry[] = [];
    let runningBytes = stagedFiles.reduce((s, item) => s + item.doc.fileSizeBytes, 0);

    for (const file of incoming) {
      const isPdf =
        file.name.toLowerCase().endsWith('.pdf') ||
        file.type === 'application/pdf' ||
        file.type === 'application/x-pdf';
      if (!isPdf) {
        errors.push(`"${file.name}" is not a PDF file.`);
        continue;
      }

      const duplicate =
        stagedFiles.some(
          (item) => item.doc.filename === file.name && item.doc.fileSizeBytes === file.size
        ) || additions.some((a) => a.doc.filename === file.name && a.doc.fileSizeBytes === file.size);
      if (duplicate) {
        errors.push(`Duplicate skipped: "${file.name}".`);
        continue;
      }

      if (file.size > MAX_CLIENT_PDF_BYTES) {
        errors.push(`"${file.name}" exceeds the 15 MB per-file size limit.`);
        continue;
      }

      if (runningBytes + file.size > MAX_TOTAL_BATCH_BYTES) {
        errors.push(`Adding "${file.name}" would exceed the 50 MB batch size limit.`);
        continue;
      }

      runningBytes += file.size;
      const hints = extractPaperMetadataHints('', file.name);
      const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      additions.push({
        file,
        doc: {
          id: docId,
          filename: file.name,
          fileSizeBytes: file.size,
          pageCount: 0,
          status: 'pending',
          metadata: {
            subjectName: syllabusSubjects.length === 1 ? syllabusSubjects[0].name : '',
            subjectId: syllabusSubjects.length === 1 ? syllabusSubjects[0].id : undefined,
            university: '',
            branch: '',
            semester: '',
            examYear: hints.examYear,
            examType: hints.examType,
            paperCode: hints.paperCode,
          },
        },
      });
    }

    if (errors.length > 0) {
      setBatchError(errors.join(' '));
    }
    if (additions.length > 0) {
      setStagedFiles((prev) => [...prev, ...additions]);
    }
  };

  const handleUpdateMetadata = (docId: string, patch: Partial<PyqPaperMetadata>) => {
    setStagedFiles((prev) =>
      prev.map((item) =>
        item.doc.id === docId
          ? { ...item, doc: { ...item.doc, metadata: { ...item.doc.metadata, ...patch } } }
          : item
      )
    );
  };

  const handleRemoveFile = (docId: string) => {
    setStagedFiles((prev) => prev.filter((item) => item.doc.id !== docId));
  };

  const processSingleDocument = async (
    entry: StagedPdfEntry
  ): Promise<{ doc: PyqPaperDocument; questions: PyqExtractedQuestion[] }> => {
    const file = entry.file;
    if (!file) {
      return { doc: entry.doc, questions: [] };
    }

    try {
      const backendRes = await extractPyqPdfViaBackend(
        file,
        entry.doc.id,
        entry.doc.metadata.examYear
      );

      const hints = extractPaperMetadataHints(
        backendRes.pages.slice(0, 2).map((p) => p.text).join('\n'),
        file.name
      );
      const effectiveYear =
        entry.doc.metadata.examYear ?? hints.examYear ?? backendRes.metadataHints.examYear ?? undefined;

      const updatedDoc: PyqPaperDocument = {
        ...entry.doc,
        pageCount: backendRes.pageCount,
        status: backendRes.status,
        errorMessage: backendRes.error || undefined,
        extractionSource: 'backend_pypdf',
        metadata: {
          ...entry.doc.metadata,
          examYear: effectiveYear,
          paperCode: entry.doc.metadata.paperCode || hints.paperCode,
        },
      };

      const mappedQs: PyqExtractedQuestion[] = backendRes.questions.map((q) => ({
        ...q,
        examYear: effectiveYear,
        marks: q.marks ?? null,
        subjectId: entry.doc.metadata.subjectId,
        subjectName: entry.doc.metadata.subjectName || undefined,
        topic: 'Unclassified',
        needsReview: q.extractionConfidence === 'low',
      }));

      return { doc: updatedDoc, questions: mappedQs };
    } catch (err) {
      if (err instanceof ExamAIError && err.status !== 0 && err.status !== 404) {
        return {
          doc: {
            ...entry.doc,
            status: 'error',
            errorMessage: err.message,
          },
          questions: [],
        };
      }

      // Backend offline -> fallback cleanly to browser Web DecompressionStream PDF extractor
      const buffer = await file.arrayBuffer();
      const clientRes = await extractPdfPagesInBrowser(buffer, file.name);
      const hints = extractPaperMetadataHints(
        clientRes.pages.slice(0, 2).map((p) => p.text).join('\n'),
        file.name
      );
      const effectiveYear = entry.doc.metadata.examYear ?? hints.examYear;

      const updatedDoc: PyqPaperDocument = {
        ...entry.doc,
        pageCount: clientRes.pageCount,
        status: clientRes.status,
        errorMessage: clientRes.error,
        extractionSource: 'client_fallback',
        metadata: {
          ...entry.doc.metadata,
          examYear: effectiveYear,
          paperCode: entry.doc.metadata.paperCode || hints.paperCode,
        },
      };

      const questions =
        clientRes.status === 'extracted'
          ? parseQuestionsLocally(
              clientRes.pages,
              entry.doc.id,
              file.name,
              effectiveYear,
              entry.doc.metadata.subjectName || undefined
            ).map((q) => ({
              ...q,
              subjectId: entry.doc.metadata.subjectId,
            }))
          : [];

      return { doc: updatedDoc, questions };
    }
  };

  const handleRetryFile = async (docId: string) => {
    const target = stagedFiles.find((s) => s.doc.id === docId);
    if (!target || isProcessing) return;
    setStagedFiles((prev) =>
      prev.map((item) =>
        item.doc.id === docId
          ? { ...item, doc: { ...item.doc, status: 'extracting', errorMessage: undefined } }
          : item
      )
    );
    const { doc } = await processSingleDocument(target);
    setStagedFiles((prev) =>
      prev.map((item) => (item.doc.id === docId ? { ...item, doc } : item))
    );
  };

  const handleStartAnalysis = async () => {
    if (stagedFiles.length === 0 || isProcessing) return;
    cancelledRef.current = false;
    setBatchError(null);
    setIsProcessing(true);

    const processedDocs: PyqPaperDocument[] = [];
    const extractedQuestions: PyqExtractedQuestion[] = [];

    try {
      for (let i = 0; i < stagedFiles.length; i++) {
        if (cancelledRef.current) return;
        const entry = stagedFiles[i];
        setProgressMessage(`Extracting (${i + 1}/${stagedFiles.length}): ${entry.doc.filename}`);
        setStagedFiles((prev) =>
          prev.map((item) =>
            item.doc.id === entry.doc.id
              ? { ...item, doc: { ...item.doc, status: 'extracting', errorMessage: undefined } }
              : item
          )
        );

        const result = await processSingleDocument(entry);
        processedDocs.push(result.doc);
        extractedQuestions.push(...result.questions);

        setStagedFiles((prev) =>
          prev.map((item) =>
            item.doc.id === entry.doc.id ? { ...item, doc: result.doc } : item
          )
        );
      }

      if (cancelledRef.current) return;

      if (extractedQuestions.length === 0) {
        setBatchError(
          'No questions could be extracted from the uploaded documents. Check any scanned, encrypted, or invalid PDFs flagged above.'
        );
        return;
      }

      // Deterministic Syllabus mapping
      const primarySubjectName =
        processedDocs.find((d) => d.metadata.subjectName)?.metadata.subjectName ||
        'PYQ Analysis';
      const primarySubjectId = processedDocs.find((d) => d.metadata.subjectId)?.metadata.subjectId;
      let enrichedQuestions = mapQuestionsToSyllabus(
        extractedQuestions,
        syllabusSubjects,
        primarySubjectId
      );

      // AI classification + pattern similarity pass across bounded chunks
      setProgressMessage(`Analysing ${enrichedQuestions.length} extracted questions...`);
      let aiStatus: PyqPatternReport['aiAnalysisStatus'] = 'deterministic_only';
      let aiNotice: string | undefined;
      let aiGroups: PyqPatternReport['similarityGroups'] = [];

      try {
        const { chunkQuestionsForPyqAnalysis } = await import('@/utils/sprint4Helpers');
        const { batches, truncatedCount } = chunkQuestionsForPyqAnalysis(
          enrichedQuestions,
          200,
          600
        );
        const syllabusPayload = syllabusSubjects.map((s) => ({
          id: s.id,
          name: s.name,
          chapters: s.chapters.map((ch) => ({
            id: ch.id,
            title: ch.title,
            topics: ch.topics.map((t) => t.title),
          })),
        }));

        const enrichMap = new Map<string, any>();
        for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
          const chunk = batches[bIdx];
          if (batches.length > 1) {
            setProgressMessage(
              `Analysing chunk ${bIdx + 1}/${batches.length} (${enrichedQuestions.length} questions)...`
            );
          }
          const aiRes = await analyzePyqPatternsWithAi({
            questions: chunk.map((q) => ({
              id: q.id,
              text: q.originalText,
              examYear: q.examYear,
              marks: q.marks ?? undefined,
            })),
            subjectHint: primarySubjectName,
            syllabusSubjects: syllabusPayload,
          });
          for (const enr of aiRes.enrichments) {
            enrichMap.set(enr.questionId, enr);
          }
          for (const g of aiRes.similarityGroups) {
            aiGroups.push({
              id: `${bIdx}_${g.groupId}`,
              conceptLabel: g.conceptLabel,
              matchKind: g.matchKind,
              rationale: g.rationale,
              questionIds: g.questionIds,
              confidence: g.confidence,
              source: 'ai',
              reviewStatus: 'suggested',
            });
          }
        }

        enrichedQuestions = enrichedQuestions.map((q) => {
          const enr = enrichMap.get(q.id);
          if (!enr) return q;
          return {
            ...q,
            normalisedText: enr.normalisedText || q.normalisedText,
            topic: enr.topic || q.topic,
            chapterId: q.chapterId || enr.suggestedChapterId || undefined,
            chapterTitle: q.chapterTitle || enr.suggestedChapterTitle || undefined,
            questionType: enr.questionType || q.questionType,
            commandWord: q.commandWord || enr.commandWord || undefined,
            conceptTag: enr.conceptTag || undefined,
            topicConfidence: enr.topicConfidence || q.topicConfidence,
            needsReview:
              q.extractionConfidence === 'low' || enr.topicConfidence === 'low',
          };
        });

        aiStatus = truncatedCount > 0 ? 'deterministic_only' : 'completed';
        if (truncatedCount > 0) {
          aiNotice = `AI pattern classification covered the first ${enrichedQuestions.length - truncatedCount} questions; ${truncatedCount} additional question(s) used deterministic similarity counts only (600-question batch limit).`;
        }
      } catch (err) {
        aiStatus = 'ai_unavailable';
        aiNotice =
          err instanceof ExamAIError
            ? `AI pattern classifier unavailable (${err.message}). Showing deterministic frequency, marks, command-word, and keyword similarity counts only.`
            : 'Backend AI classifier unreachable. Showing deterministic extraction counts and local similarity clustering.';
      }

      if (cancelledRef.current) return;

      const allGroups = detectDeterministicSimilarityGroups(enrichedQuestions, aiGroups);
      const reportTitle = `${primarySubjectName} (${processedDocs.filter((d) => d.status === 'extracted').length} Papers)`;
      const report = buildPyqPatternReport({
        id: `pyqrep_${Date.now()}`,
        title: reportTitle,
        subjectName: primarySubjectName,
        aiAnalysisStatus: aiStatus,
        aiNotice,
        documents: processedDocs,
        questions: enrichedQuestions,
        similarityGroups: allGroups,
        syllabusSubjects,
      });

      const saved = await savePyqPatternReport(report);
      setActiveReport(saved);
      await refreshHistory();

      // Route to Review queue when flagged items need human verification, else directly to Report
      if (saved.summary.questionsNeedingReview > 0) {
        setStage('review');
      } else {
        setStage('report');
      }
      addToast({
        type: 'success',
        message: `Extracted ${saved.summary.totalExtractedQuestions} questions across ${saved.summary.papersProcessed} paper(s).`,
      });
    } finally {
      setIsProcessing(false);
      setProgressMessage('');
    }
  };

  const pendingSaveTimerRef = React.useRef<number | null>(null);
  const pendingRebuiltRef = React.useRef<PyqPatternReport | null>(null);

  const flushPendingReportSave = async () => {
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
    }
    const pending = pendingRebuiltRef.current;
    pendingRebuiltRef.current = null;
    if (pending) {
      const saved = await savePyqPatternReport(pending);
      setActiveReport((cur) => (cur && cur.id === saved.id ? cur : saved));
      await refreshHistory();
    }
  };

  const handleRebuildReport = (
    nextQuestions: PyqExtractedQuestion[],
    nextGroups: PyqPatternReport['similarityGroups'],
    immediate: boolean = false
  ) => {
    if (!activeReport) return;
    const rebuilt = buildPyqPatternReport({
      id: activeReport.id,
      title: activeReport.title,
      subjectName: activeReport.subjectName,
      createdAt: activeReport.createdAt,
      aiAnalysisStatus: activeReport.aiAnalysisStatus,
      aiNotice: activeReport.aiNotice,
      documents: activeReport.documents,
      questions: nextQuestions,
      similarityGroups: nextGroups,
      syllabusSubjects,
    });
    setActiveReport(rebuilt);
    pendingRebuiltRef.current = rebuilt;
    if (immediate) {
      void flushPendingReportSave();
      return;
    }
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current);
    }
    pendingSaveTimerRef.current = window.setTimeout(() => {
      void flushPendingReportSave();
    }, 250);
  };

  if (stage === 'review' && activeReport) {
    return (
      <QuestionReviewStage
        questions={activeReport.questions}
        similarityGroups={activeReport.similarityGroups}
        syllabusSubjects={syllabusSubjects}
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
        onUpdateQuestion={(id, patch) => {
          const next = activeReport.questions.map((q) =>
            q.id === id ? { ...q, ...patch } : q
          );
          handleRebuildReport(next, activeReport.similarityGroups);
        }}
        onRemoveQuestion={(id) => {
          const next = activeReport.questions.map((q) =>
            q.id === id ? { ...q, removed: true } : q
          );
          handleRebuildReport(next, activeReport.similarityGroups, true);
        }}
        onUpdateGroupStatus={(groupId, status) => {
          const nextGroups = activeReport.similarityGroups.map((g) =>
            g.id === groupId ? { ...g, reviewStatus: status } : g
          );
          handleRebuildReport(activeReport.questions, nextGroups, true);
        }}
        onBackToUpload={() => {
          void flushPendingReportSave();
          setStage('upload');
        }}
        onFinalizeReport={() => {
          void flushPendingReportSave();
          setStage('report');
        }}
      />
    );
  }

  if (stage === 'report' && activeReport) {
    return (
      <PatternReportView
        report={activeReport}
        existingQuestionBank={questionBank}
        searchQuery={searchQuery}
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
        onEditReview={() => setStage('review')}
        onNewAnalysis={() => setStage('upload')}
        onUpdateGroupStatus={(groupId, status) => {
          const nextGroups = activeReport.similarityGroups.map((g) =>
            g.id === groupId ? { ...g, reviewStatus: status } : g
          );
          handleRebuildReport(activeReport.questions, nextGroups);
        }}
        onSaveToQuestionBank={async (chosen) => {
          const existingNorms = new Set(
            questionBank.map((b) =>
              b.questionText.toLowerCase().replace(/\s+/g, ' ').trim()
            )
          );
          let savedCount = 0;
          let skippedDuplicates = 0;
          const now = new Date().toISOString();

          for (const q of chosen) {
            const norm = q.originalText.toLowerCase().replace(/\s+/g, ' ').trim();
            if (existingNorms.has(norm)) {
              skippedDuplicates++;
              continue;
            }
            existingNorms.add(norm);
            const bankItem: ExamBankQuestion = {
              id: `qb_pyq_${q.id}`,
              questionText: q.originalText,
              subjectId: q.subjectId,
              subjectName: q.subjectName || activeReport.subjectName,
              chapterId: q.chapterId,
              chapterTitle: q.chapterTitle,
              topic: q.topic,
              difficulty:
                typeof q.marks === 'number' && q.marks >= 7
                  ? 'hard'
                  : typeof q.marks === 'number' && q.marks <= 3
                  ? 'easy'
                  : 'medium',
              personalRating: 3,
              examYear: q.examYear,
              examSourceName: `${q.sourceFilename} (p.${q.pageNumber})`,
              tags: [
                'pyq-explorer',
                q.questionType,
                ...(q.commandWord ? [q.commandWord] : []),
                ...(q.marks ? [`${q.marks}M`] : []),
              ],
              personalNotes: `Extracted from ${q.sourceFilename}, page ${q.pageNumber}. Normalised: ${q.normalisedText}`,
              createdAt: now,
              updatedAt: now,
            };
            await addBankQuestion(bankItem);
            savedCount++;
          }
          return { saved: savedCount, skippedDuplicates };
        }}
      />
    );
  }

  return (
    <PdfUploadStage
      stagedFiles={stagedFiles}
      syllabusSubjects={syllabusSubjects}
      reportHistory={reportHistory}
      isProcessing={isProcessing}
      progressMessage={progressMessage}
      batchError={batchError}
      isDark={isDark}
      accentColor={accentColor}
      contrastText={contrastText}
      onAddFiles={handleAddFiles}
      onUpdateMetadata={handleUpdateMetadata}
      onRemoveFile={handleRemoveFile}
      onRetryFile={handleRetryFile}
      onStartAnalysis={handleStartAnalysis}
      onCancelAnalysis={() => {
        cancelledRef.current = true;
        setIsProcessing(false);
        setProgressMessage('');
      }}
      onOpenSavedReport={async (reportId) => {
        const loaded = await getPyqPatternReport(reportId);
        if (loaded) {
          setActiveReport(loaded);
          setStage('report');
        } else {
          addToast({ type: 'error', message: 'Saved report could not be loaded.' });
        }
      }}
      onDeleteSavedReport={async (reportId) => {
        await deletePyqPatternReport(reportId);
        await refreshHistory();
        addToast({ type: 'info', message: 'Deleted PYQ pattern report' });
      }}
      onClearAllReports={async () => {
        await clearAllPyqPatternReports();
        await refreshHistory();
        addToast({ type: 'info', message: 'Cleared all saved PYQ pattern reports' });
      }}
    />
  );
};
