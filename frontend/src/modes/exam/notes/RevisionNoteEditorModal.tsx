import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button, fieldClass, labelClass } from '@/panel/ui';
import { Modal } from '@/components/Modal';
import { RevisionNote, SyllabusSubject } from '@/types';
import { ExamAIError, generateExamRevisionNote } from '@/services/api/examAi';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';
import { SyllabusSuggestionBanner } from '../components/SyllabusSuggestionBanner';

interface RevisionNoteEditorModalProps {
  isOpen: boolean;
  initialNote?: RevisionNote | null;
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  syllabusSubjects: SyllabusSubject[];
  onClose: () => void;
  onSubmit: (note: RevisionNote) => Promise<void>;
}

function linesToArray(raw: string): string[] {
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

function parseDefinitions(raw: string): Array<{ term: string; definition: string }> {
  return linesToArray(raw)
    .map((line) => {
      const idx = line.indexOf(':');
      if (idx === -1) return { term: line, definition: '' };
      return {
        term: line.slice(0, idx).trim(),
        definition: line.slice(idx + 1).trim(),
      };
    })
    .filter((d) => d.term.length > 0);
}

export const RevisionNoteEditorModal: React.FC<RevisionNoteEditorModalProps> = ({
  isOpen,
  initialNote,
  prefillCapture,
  syllabusSubjects,
  onClose,
  onSubmit,
}) => {
  const [sourceText, setSourceText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');

  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [summary, setSummary] = useState('');
  const [headings, setHeadings] = useState<
    Array<{ heading: string; subheadings?: string[]; points: string[] }>
  >([]);
  const [keyPointsText, setKeyPointsText] = useState('');
  const [definitionsText, setDefinitionsText] = useState('');
  const [conceptsText, setConceptsText] = useState('');
  const [examplesText, setExamplesText] = useState('');
  const [formulasText, setFormulasText] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const autoTriggeredKeyRef = useRef<string | null>(null);
  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  const syllabusSuggestion = useMemo(
    () =>
      prefillCapture && !initialNote
        ? suggestSyllabusMatch(syllabusSubjects, prefillCapture)
        : { confidence: 'none' as const },
    [syllabusSubjects, prefillCapture, initialNote],
  );

  const runGeneration = useCallback(
    async (rawText: string, hintTitle?: string, hintSubject?: string, hintChapter?: string) => {
      const trimmed = rawText.trim();
      if (trimmed.length < 20) {
        setAiError('Please provide at least 20 characters of source text to generate notes.');
        return;
      }

      setIsGenerating(true);
      setAiError(null);
      try {
        const generated = await generateExamRevisionNote({
          text: trimmed.slice(0, 15000),
          title: hintTitle || undefined,
          subject: hintSubject || undefined,
          chapter: hintChapter || undefined,
        });

        setTitle((prev) => generated.title || prev || 'Revision Notes');
        setSummary(generated.summary || '');
        setHeadings(generated.headings || []);
        setKeyPointsText((generated.keyPoints || []).join('\n'));
        setDefinitionsText(
          (generated.definitions || [])
            .map((d) => (d.definition ? `${d.term}: ${d.definition}` : d.term))
            .join('\n'),
        );
        setConceptsText((generated.importantConcepts || []).join('\n'));
        setExamplesText((generated.examples || []).join('\n'));
        setFormulasText((generated.formulas || []).join('\n'));
      } catch (err) {
        const msg =
          err instanceof ExamAIError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Failed to generate revision notes.';
        setAiError(msg);
      } finally {
        setIsGenerating(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) {
      autoTriggeredKeyRef.current = null;
      return;
    }
    setAiError(null);
    setIsGenerating(false);
    setIsSaving(false);

    if (initialNote) {
      setSourceText('');
      setSourceUrl(initialNote.sourceUrl || '');
      setSourceTitle(initialNote.sourceTitle || '');
      setTitle(initialNote.title);
      setSubjectId(initialNote.subjectId || '');
      setChapterId(initialNote.chapterId || '');
      setSubject(initialNote.subject || '');
      setTopic(initialNote.topic || '');
      setSummary(initialNote.summary || '');
      setHeadings(initialNote.headings || []);
      setKeyPointsText((initialNote.keyPoints || []).join('\n'));
      setDefinitionsText(
        (initialNote.definitions || [])
          .map((d) => (d.definition ? `${d.term}: ${d.definition}` : d.term))
          .join('\n'),
      );
      setConceptsText((initialNote.importantConcepts || []).join('\n'));
      setExamplesText((initialNote.examples || []).join('\n'));
      setFormulasText((initialNote.importantFormulas || []).join('\n'));
    } else {
      const capturedText = prefillCapture?.text || '';
      const capturedTitle = prefillCapture?.title || '';
      const match = prefillCapture
        ? suggestSyllabusMatch(subjectsRef.current, prefillCapture)
        : { confidence: 'none' as const };

      const appliedSubjectId = match.confidence === 'high' && match.subjectId ? match.subjectId : '';
      const appliedChapterId = match.confidence === 'high' && match.chapterId ? match.chapterId : '';
      const appliedSubjectName = match.confidence === 'high' ? match.subjectName || '' : '';
      const appliedChapterTitle = match.confidence === 'high' ? match.chapterTitle || '' : '';

      setSourceText(capturedText);
      setSourceUrl(prefillCapture?.url || '');
      setSourceTitle(capturedTitle);
      setTitle(capturedTitle ? `${capturedTitle.slice(0, 80)}` : '');
      setSubjectId(appliedSubjectId);
      setChapterId(appliedChapterId);
      setSubject(appliedSubjectName);
      setTopic(appliedChapterTitle);
      setSummary('');
      setHeadings([]);
      setKeyPointsText('');
      setDefinitionsText('');
      setConceptsText('');
      setExamplesText('');
      setFormulasText('');

      const triggerKey = `${capturedText.slice(0, 40)}_${prefillCapture?.url || ''}`;
      if (capturedText.trim().length >= 20 && autoTriggeredKeyRef.current !== triggerKey) {
        autoTriggeredKeyRef.current = triggerKey;
        runGeneration(
          capturedText,
          capturedTitle || undefined,
          appliedSubjectName || undefined,
          appliedChapterTitle || undefined,
        );
      }
    }
  }, [isOpen, initialNote, prefillCapture, runGeneration]);

  const selectedSyllabusSubject = syllabusSubjects.find((s) => s.id === subjectId);
  const availableChapters = selectedSyllabusSubject?.chapters || [];

  const handleGenerateWithAI = async () => {
    const selectedChapter = availableChapters.find((c) => c.id === chapterId);
    await runGeneration(
      sourceText,
      title.trim() || sourceTitle.trim() || undefined,
      selectedSyllabusSubject?.name || subject.trim() || undefined,
      selectedChapter?.title || undefined,
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isSaving) return;

    setIsSaving(true);
    try {
      const selectedChapter = availableChapters.find((c) => c.id === chapterId);
      const now = new Date().toISOString();

      const payload: RevisionNote = {
        id: initialNote?.id || `rev_${Date.now()}`,
        title: title.trim(),
        subject: selectedSyllabusSubject?.name || subject.trim() || 'General',
        topic: topic.trim() || selectedChapter?.title || 'Core',
        subjectId: selectedSyllabusSubject?.id || undefined,
        chapterId: selectedChapter?.id || undefined,
        chapterTitle: selectedChapter?.title || initialNote?.chapterTitle || undefined,
        summary: summary.trim(),
        headings: headings.length > 0 ? headings : undefined,
        keyPoints: linesToArray(keyPointsText),
        definitions: parseDefinitions(definitionsText),
        importantConcepts: linesToArray(conceptsText),
        examples: linesToArray(examplesText),
        importantFormulas: linesToArray(formulasText),
        sourceUrl: sourceUrl.trim() || undefined,
        sourceTitle: sourceTitle.trim() || undefined,
        createdAt: initialNote?.createdAt || now,
        updatedAt: now,
      };

      await onSubmit(payload);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialNote ? 'Edit note' : 'Add note'}
      footer={
        <>
          <Button
            kind="main"
            className="flex-1"
            type="submit"
            form="anvil-exam-revision-note-form"
            disabled={isSaving || !title.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="anvil-exam-revision-note-form" onSubmit={handleSave} className="space-y-4">
        {/* Source Text + AI Generator Section (for new notes or retry) */}
        {!initialNote && (
          <div className="space-y-3 pb-4 border-b border-line">
            <label className={labelClass}>
              Text for AI
              <textarea
                rows={3}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                className={`${fieldClass} resize-y`}
              />
              {sourceText.trim().length > 14000 && (
                <span className="font-medium text-faint">{sourceText.trim().length} of 15000 letters</span>
              )}
            </label>

            {aiError && (
              <p role="alert" className="text-sm text-rose-500">
                {aiError}
              </p>
            )}

            <Button
              kind="main"
              className="w-full"
              icon={Sparkles}
              disabled={isGenerating || sourceText.trim().length < 20}
              onClick={handleGenerateWithAI}
            >
              {isGenerating ? 'Writing…' : summary ? 'Write Again' : 'Write Notes'}
            </Button>
          </div>
        )}

        <SyllabusSuggestionBanner
          suggestion={syllabusSuggestion}
          currentSubjectId={subjectId}
          currentChapterId={chapterId}
          onApply={(sid, cid) => {
            const subObj = syllabusSubjects.find((s) => s.id === sid);
            setSubjectId(sid);
            if (subObj) setSubject(subObj.name);
            setChapterId(cid || '');
            if (cid && !topic.trim()) {
              const ch = subObj?.chapters.find((c) => c.id === cid);
              if (ch) setTopic(ch.title);
            }
          }}
        />

        <label className={labelClass}>
          Title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Deadlock Prevention & Banker's Algorithm"
            className={fieldClass}
          />
        </label>

        {/* From syllabus & Chapter */}
        {syllabusSubjects.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              From syllabus
              <select
                value={subjectId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setSubjectId(sid);
                  setChapterId('');
                  const matched = syllabusSubjects.find((s) => s.id === sid);
                  if (matched) setSubject(matched.name);
                }}
                className={fieldClass}
              >
                <option value="">None</option>
                {syllabusSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Chapter
              <select
                value={chapterId}
                disabled={!subjectId || availableChapters.length === 0}
                onChange={(e) => setChapterId(e.target.value)}
                className={fieldClass}
              >
                <option value="">None</option>
                {availableChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            Subject
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Operating Systems"
              className={fieldClass}
            />
          </label>
          <label className={labelClass}>
            Topic
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Synchronization"
              className={fieldClass}
            />
          </label>
        </div>

        <label className={labelClass}>
          Summary
          <textarea
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className={`${fieldClass} resize-y`}
          />
        </label>

        {/* Editable Structured Headings Preview */}
        {headings.length > 0 && (
          <div className="space-y-1.5">
            <span className={labelClass}>Sections</span>
            <div className="space-y-2">
              {headings.map((sec, idx) => (
                <div key={idx} className="rounded-xl border border-line p-3 pt-1.5">
                  <input
                    type="text"
                    value={sec.heading}
                    onChange={(e) =>
                      setHeadings((prev) =>
                        prev.map((h, i) => (i === idx ? { ...h, heading: e.target.value } : h)),
                      )
                    }
                    className={`${fieldClass} font-bold`}
                  />
                  <textarea
                    rows={2}
                    value={(sec.points || []).join('\n')}
                    onChange={(e) =>
                      setHeadings((prev) =>
                        prev.map((h, i) => (i === idx ? { ...h, points: linesToArray(e.target.value) } : h)),
                      )
                    }
                    className={`${fieldClass} resize-none`}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <label className={labelClass}>
          Key points, one per line
          <textarea
            rows={3}
            value={keyPointsText}
            onChange={(e) => setKeyPointsText(e.target.value)}
            placeholder={'Key point 1\nKey point 2'}
            className={`${fieldClass} resize-y`}
          />
        </label>

        <label className={labelClass}>
          Definitions, like “Term: meaning”
          <textarea
            rows={2}
            value={definitionsText}
            onChange={(e) => setDefinitionsText(e.target.value)}
            placeholder="Deadlock: Situation where processes wait indefinitely for each other"
            className={`${fieldClass} resize-y`}
          />
        </label>

        <label className={labelClass}>
          Remember, one per line
          <textarea
            rows={2}
            value={conceptsText}
            onChange={(e) => setConceptsText(e.target.value)}
            className={`${fieldClass} resize-y`}
          />
        </label>

        <label className={labelClass}>
          Examples, one per line
          <textarea
            rows={2}
            value={examplesText}
            onChange={(e) => setExamplesText(e.target.value)}
            className={`${fieldClass} resize-y`}
          />
        </label>

        <label className={labelClass}>
          Formulas, one per line
          <textarea
            rows={2}
            value={formulasText}
            onChange={(e) => setFormulasText(e.target.value)}
            placeholder="Need[i] = Max[i] - Allocation[i]"
            className={`${fieldClass} font-mono resize-y`}
          />
        </label>
      </form>
    </Modal>
  );
};
