import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { studioApi } from '@/studio/services/studioApi';
import { useStudioStore } from '@/studio/store/useStudioStore';
import {
  buildPyqAnalyzePayload,
  getPyqDocumentStatusBadge,
} from '@/studio/utils/pyqAnalyzeContract';
import type {
  PyqAiEnrichment,
  PyqExtractedCandidate,
  PyqPaperExtractResponse,
  PyqPatternSyllabusSubjectInput,
  PyqSimilarityGroup,
} from '@/studio/types/studio';

interface UploadedPyqDoc {
  id: string;
  file: File;
  yearInput: string;
  extracted?: PyqPaperExtractResponse;
  error?: string;
}

export const PyqExplorerPage: React.FC = () => {
  const { subjects, resources } = useStudioStore();
  const [docs, setDocs] = useState<UploadedPyqDoc[]>([]);
  const [subjectName, setSubjectName] = useState('');
  const [processing, setProcessing] = useState(false);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [enrichments, setEnrichments] = useState<Record<string, PyqAiEnrichment>>({});
  const [groups, setGroups] = useState<PyqSimilarityGroup[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSelectFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const added: UploadedPyqDoc[] = [];
    for (const file of Array.from(fileList)) {
      if (!file.name.toLowerCase().endsWith('.pdf')) continue;
      if (docs.some((d) => d.file.name === file.name && d.file.size === file.size)) continue;
      const yearMatch = file.name.match(/\b(20\d{2}|19\d{2})\b/);
      added.push({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        yearInput: yearMatch ? yearMatch[1] : '',
      });
    }
    if (added.length) setDocs((prev) => [...prev, ...added]);
  };

  const handleExtractAll = async () => {
    if (docs.length === 0) return;
    setProcessing(true);
    setErrorMsg(null);
    const updated: UploadedPyqDoc[] = [];
    const allQuestions: PyqExtractedCandidate[] = [];

    for (const doc of docs) {
      try {
        const yearNum = doc.yearInput.trim() ? Number(doc.yearInput.trim()) : undefined;
        const extracted = await studioApi.extractPyqPdf(doc.file, doc.id, yearNum);
        updated.push({ ...doc, extracted, error: extracted.error || undefined });
        allQuestions.push(...extracted.questions);
      } catch (err) {
        updated.push({
          ...doc,
          error: err instanceof Error ? err.message : 'PDF extraction failed.',
        });
      }
    }
    setDocs(updated);
    setProcessing(false);

    if (allQuestions.length > 0) {
      const syllabusSubjects: PyqPatternSyllabusSubjectInput[] = subjects.map((sub) => {
        const subChapters = resources
          .filter((r) => r.subjectId === sub.id && r.extractedChapters.length > 0)
          .flatMap((r) =>
            r.extractedChapters.map((ch, idx) => ({
              id: `${r.id}_ch_${idx}`,
              title: ch,
              topics: [] as string[],
            }))
          );
        return {
          id: sub.id,
          name: sub.name,
          chapters: subChapters,
        };
      });

      const payload = buildPyqAnalyzePayload({
        questions: allQuestions,
        subjectName,
        syllabusSubjects,
      });

      if (payload.questions.length === 0) {
        setErrorMsg(
          `Extracted ${allQuestions.length} candidate fragment(s), but none met the minimum 5-character question requirement for AI classification.`
        );
        return;
      }

      setAnalyzingAi(true);
      try {
        const aiRes = await studioApi.analyzePyqPatterns(payload);
        const map: Record<string, PyqAiEnrichment> = {};
        for (const e of aiRes.enrichments) map[e.questionId] = e;
        setEnrichments(map);
        setGroups(aiRes.similarityGroups || []);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `Deterministic extraction succeeded (${allQuestions.length} questions), AI topic grouping unavailable: ${err.message}`
            : 'AI pattern enrichment unavailable.'
        );
      } finally {
        setAnalyzingAi(false);
      }
    }
  };

  const allQuestions = useMemo(
    () => docs.flatMap((d) => d.extracted?.questions || []),
    [docs]
  );

  const topicStats = useMemo(() => {
    const counts = new Map<string, { topic: string; qCount: number; docIds: Set<string>; years: Record<string, number> }>();
    for (const q of allQuestions) {
      const topic = enrichments[q.id]?.topic || 'Unclassified';
      const entry = counts.get(topic) || {
        topic,
        qCount: 0,
        docIds: new Set<string>(),
        years: {},
      };
      entry.qCount += 1;
      entry.docIds.add(q.sourceDocId);
      const yrKey = q.examYear ? String(q.examYear) : 'Unknown Year';
      entry.years[yrKey] = (entry.years[yrKey] || 0) + 1;
      counts.set(topic, entry);
    }
    return Array.from(counts.values()).sort((a, b) => b.qCount - a.qCount);
  }, [allQuestions, enrichments]);

  const commandWordStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of allQuestions) {
      const cw = enrichments[q.id]?.commandWord || q.commandWord;
      if (cw) counts.set(cw, (counts.get(cw) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [allQuestions, enrichments]);

  const filteredQuestions = useMemo(() => {
    if (!selectedTopic) return allQuestions;
    return allQuestions.filter((q) => (enrichments[q.id]?.topic || 'Unclassified') === selectedTopic);
  }, [allQuestions, enrichments, selectedTopic]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#FF6B5A]" />
              <span>Multi-PDF PYQ Pattern Explorer</span>
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Upload multiple previous-year question papers together to analyze recurring topics, year trends, marks, and command words.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-xs text-amber-200">
            {errorMsg}
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={subjectName}
            onChange={(e) => setSubjectName(e.target.value)}
            placeholder="Subject Name (optional, e.g. Operating Systems)"
            className="rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs text-white"
          />
          <label className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#171B22] hover:bg-[#1D222B] border border-[#252A34] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
            <Upload className="w-4 h-4 text-[#34D399]" />
            <span>Select Past Paper PDFs</span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => handleSelectFiles(e.target.files)}
            />
          </label>
        </div>

        {docs.length > 0 && (
          <div className="space-y-2.5">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className="rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#34D399] shrink-0" />
                  <span className="font-medium text-white truncate">{doc.file.name}</span>
                  {doc.extracted && (() => {
                    const badge = getPyqDocumentStatusBadge(doc.extracted);
                    const toneCls =
                      badge.tone === 'ok'
                        ? 'bg-[#34D399]/15 text-[#34D399]'
                        : badge.tone === 'error'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-amber-500/15 text-amber-300';
                    return (
                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${toneCls}`}>
                        {badge.label}
                      </span>
                    );
                  })()}
                  {doc.error && !doc.extracted && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300">
                      {doc.error}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    placeholder="Year"
                    value={doc.yearInput}
                    onChange={(e) =>
                      setDocs((prev) =>
                        prev.map((d) => (d.id === doc.id ? { ...d, yearInput: e.target.value } : d))
                      )
                    }
                    className="w-20 rounded-lg bg-[#12151A] border border-[#252A34] px-2 py-1 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setDocs((prev) => prev.filter((d) => d.id !== doc.id))}
                    className="p-1 text-[#6B7280] hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={handleExtractAll}
              disabled={processing || analyzingAi}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90 disabled:opacity-50"
            >
              {(processing || analyzingAi) ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {processing
                  ? 'Extracting PDFs...'
                  : analyzingAi
                  ? 'Analyzing Topic Patterns...'
                  : 'Extract & Analyze Papers'}
              </span>
            </button>
          </div>
        )}
      </div>

      {allQuestions.length > 0 && (
        <div className="grid lg:grid-cols-3 gap-5">
          {/* Topic Frequency */}
          <div className="lg:col-span-2 rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Topic Frequency Across Papers</h3>
              {selectedTopic && (
                <button
                  type="button"
                  onClick={() => setSelectedTopic(null)}
                  className="text-xs text-[#34D399] hover:underline"
                >
                  Clear filter ({selectedTopic})
                </button>
              )}
            </div>
            <div className="space-y-2.5">
              {topicStats.map((t) => {
                const maxCount = topicStats[0]?.qCount || 1;
                return (
                  <button
                    key={t.topic}
                    type="button"
                    onClick={() => setSelectedTopic(selectedTopic === t.topic ? null : t.topic)}
                    className={`w-full text-left rounded-xl p-2.5 border transition-colors ${
                      selectedTopic === t.topic
                        ? 'bg-[#34D399]/10 border-[#34D399]/40'
                        : 'bg-[#171B22] border-[#252A34] hover:border-[#353C4A]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-semibold text-white">{t.topic}</span>
                      <span className="text-[#9CA3AF]">
                        {t.qCount} Qs · {t.docIds.size} paper(s)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#12151A] overflow-hidden">
                      <div
                        className="h-full bg-[#34D399]"
                        style={{ width: `${(t.qCount / maxCount) * 100}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Command Words & Groups */}
          <div className="space-y-5">
            <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Command Words</h3>
              {commandWordStats.length === 0 ? (
                <p className="text-xs text-[#9CA3AF]">No command words matched.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {commandWordStats.map(([cw, cnt]) => (
                    <span
                      key={cw}
                      className="text-xs px-2.5 py-1 rounded-lg bg-[#171B22] border border-[#252A34] text-[#E5E7EB]"
                    >
                      {cw} <span className="text-[#34D399] font-mono">×{cnt}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {groups.length > 0 && (
              <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-3">
                <h3 className="text-sm font-bold text-white">Repeated / Related Concepts</h3>
                <div className="space-y-2.5">
                  {groups.map((grp) => (
                    <div
                      key={grp.groupId}
                      className="rounded-xl bg-[#171B22] border border-[#252A34] p-3 text-xs space-y-1"
                    >
                      <div className="font-semibold text-[#34D399]">{grp.conceptLabel}</div>
                      <p className="text-[#9CA3AF] leading-relaxed">{grp.rationale}</p>
                      <div className="text-[10px] text-[#6B7280] uppercase">
                        {grp.matchKind.replace('_', ' ')} · {grp.questionIds.length} questions
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Extracted Questions Table */}
      {filteredQuestions.length > 0 && (
        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">
            Extracted PYQ Evidence ({filteredQuestions.length})
          </h3>
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {filteredQuestions.map((q) => (
              <div
                key={q.id}
                className="rounded-xl bg-[#171B22] border border-[#252A34] p-3 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                  <span>
                    {q.sourceFilename} · p.{q.pageNumber}
                    {q.questionNumber ? ` · Q${q.questionNumber}` : ''}
                    {q.examYear ? ` · ${q.examYear}` : ''}
                    {q.marks ? ` · ${q.marks} Marks` : ''}
                  </span>
                  {q.needsReview && (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <AlertTriangle className="w-3 h-3" /> Low confidence
                    </span>
                  )}
                </div>
                <p className="text-[#F3F4F6] leading-relaxed">{q.originalText}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
