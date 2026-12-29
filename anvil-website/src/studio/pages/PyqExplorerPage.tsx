import React, { useMemo, useState } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import { Button, H2, IconButton, INPUT, Notice, Panel, Title } from '@/studio/components/ui';
import { studioApi } from '@/studio/services/studioApi';
import { useStudioStore } from '@/studio/store/useStudioStore';
import { buildPyqAnalyzePayload, getPyqDocumentStatusBadge } from '@/studio/utils/pyqAnalyzeContract';
import type {
  PyqAiEnrichment,
  PyqExtractedCandidate,
  PyqPaperExtractResponse,
  PyqPatternSyllabusSubjectInput,
  PyqSimilarityGroup,
} from '@/studio/types/studio';
import { MathText } from '../components/MathText';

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
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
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
          error: err instanceof Error ? err.message : 'Could not read this PDF.',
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
          'No complete questions were found in these PDFs.'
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
            ? `Found ${allQuestions.length} questions, but could not group them by topic: ${err.message}`
            : 'Could not group the questions by topic.'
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
      const topic = enrichments[q.id]?.topic || 'Other';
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
    return allQuestions.filter((q) => (enrichments[q.id]?.topic || 'Other') === selectedTopic);
  }, [allQuestions, enrichments, selectedTopic]);

  const busy = processing || analyzingAi;
  const words = commandWordStats.slice(0, 8);

  return (
    <>
      <Title lead="What keeps" word="coming?">
        Add past papers and see which topics repeat.
      </Title>
      {errorMsg && <Notice>{errorMsg}</Notice>}

      <Panel className="space-y-4">
        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleSelectFiles(e.dataTransfer.files);
          }}
          className="block rounded-3xl border-2 border-dashed border-[#3A3A3A] hover:border-[#FF6B5A]/60 focus-within:border-[#FF6B5A] p-8 text-center cursor-pointer transition-colors"
        >
          <Upload className="w-8 h-8 mx-auto mb-3 text-[#FF6B5A]" />
          <span className="block font-extrabold tracking-tight text-xl">Drop past papers here</span>
          <span className="block text-sm text-[#A7A7A7] mt-1">or click to choose PDFs</span>
          <input
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="sr-only"
            onChange={(e) => {
              handleSelectFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>

        {docs.length > 0 && (
          <>
            <ul className="divide-y divide-[#2A2A2A] text-sm">
              {docs.map((doc) => {
                const badge = doc.extracted && getPyqDocumentStatusBadge(doc.extracted);
                const problem = doc.error || (badge && badge.tone !== 'ok');
                return (
                  <li key={doc.id} className="flex items-center gap-3 py-2">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{doc.file.name}</p>
                      {(badge || doc.error) && (
                        <p className={problem ? 'text-amber-300' : 'text-[#34D399]'}>{badge ? badge.label : doc.error}</p>
                      )}
                    </div>
                    <input
                      type="number"
                      placeholder="Year"
                      aria-label={`Year of ${doc.file.name}`}
                      value={doc.yearInput}
                      onChange={(e) =>
                        setDocs((prev) => prev.map((d) => (d.id === doc.id ? { ...d, yearInput: e.target.value } : d)))
                      }
                      className={`${INPUT} h-10 max-w-24`}
                    />
                    <IconButton
                      title={`Remove ${doc.file.name}`}
                      disabled={busy}
                      onClick={() => setDocs((prev) => prev.filter((d) => d.id !== doc.id))}
                    >
                      <X className="w-4 h-4" />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="Subject (optional)"
                aria-label="Subject (optional)"
                className={`${INPUT} sm:max-w-xs`}
              />
              <Button onClick={() => void handleExtractAll()} disabled={busy} className="h-12">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {processing ? 'Reading papers…' : analyzingAi ? 'Finding topics…' : 'Find Patterns'}
              </Button>
            </div>
          </>
        )}
      </Panel>

      {allQuestions.length > 0 && !busy && (
        <Panel className="space-y-4">
          <H2>Most asked topics</H2>
          <ul className="space-y-2">
            {topicStats.map((t) => {
              const on = selectedTopic === t.topic;
              return (
                <li key={t.topic}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSelectedTopic(on ? null : t.topic)}
                    className={`w-full text-left rounded-2xl px-4 py-3 border transition cursor-pointer ${
                      on ? 'border-[#FF6B5A] bg-[#FF6B5A]/10' : 'border-transparent hover:bg-[#222222]'
                    }`}
                  >
                    <span className="flex justify-between gap-3 mb-2 text-sm">
                      <span className="font-bold truncate">{t.topic}</span>
                      <span className="text-[#A7A7A7]">{t.qCount}×</span>
                    </span>
                    <span className="block h-2 rounded-full bg-[#2A2A2A] overflow-hidden">
                      <span
                        className="block h-full rounded-full bg-[#FF6B5A]"
                        style={{ width: `${(t.qCount / (topicStats[0]?.qCount || 1)) * 100}%` }}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {words.length > 0 && (
            <p className="text-sm text-[#A7A7A7]">
              Questions often say: <span className="text-[#F5F5F5]">{words.map(([word, n]) => `${word} (${n})`).join(', ')}</span>
            </p>
          )}
        </Panel>
      )}

      {groups.length > 0 && !busy && (
        <Panel className="space-y-4">
          <H2>Asked again and again</H2>
          <ul className="space-y-4">
            {groups.map((grp) => (
              <li key={grp.groupId}>
                <p className="font-bold">
                  {grp.conceptLabel} <span className="text-[#FF6B5A]">{grp.questionIds.length}×</span>
                </p>
                <p className="text-sm text-[#A7A7A7]"><MathText text={grp.rationale} /></p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {filteredQuestions.length > 0 && !busy && (
        <Panel className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <H2>{selectedTopic || 'All questions'}</H2>
            {selectedTopic && (
              <Button look="quiet" onClick={() => setSelectedTopic(null)}>
                Show all
              </Button>
            )}
          </div>
          <ul className="divide-y divide-[#2A2A2A]">
            {filteredQuestions.map((q) => (
              <li key={q.id} className="py-3">
                <p className="leading-relaxed"><MathText text={q.originalText} /></p>
                <p className="text-sm text-[#A7A7A7] mt-1">
                  {[q.examYear, q.marks && `${q.marks} marks`, `${q.sourceFilename}, page ${q.pageNumber}`].filter(Boolean).join(' · ')}
                  {q.needsReview && <span className="text-amber-300"> · may be misread</span>}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
};
