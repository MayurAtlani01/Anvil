import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, Sparkles } from 'lucide-react';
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
  isDark: boolean;
  accentColor: string;
  contrastText: string;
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
  isDark,
  accentColor,
  contrastText,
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
    [syllabusSubjects, prefillCapture, initialNote]
  );

  const runGeneration = useCallback(
    async (
      rawText: string,
      hintTitle?: string,
      hintSubject?: string,
      hintChapter?: string
    ) => {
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
            .join('\n')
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
    []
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
          .join('\n')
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
          appliedChapterTitle || undefined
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
      selectedChapter?.title || undefined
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

  const inputClass = `w-full p-2 rounded-md text-xs focus:outline-none border ${
    isDark
      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
      : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
  }`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialNote ? 'Edit Revision Note' : 'Create / Generate Revision Note'}
      description={
        prefillCapture
          ? 'Review your captured text, generate AI notes, and edit before saving.'
          : 'Generate structured revision notes with AI or write them manually.'
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
              isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="anvil-exam-revision-note-form"
            disabled={isSaving || !title.trim()}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{initialNote ? 'Save Changes' : 'Save Revision Note'}</span>
          </button>
        </>
      }
    >
      <form id="anvil-exam-revision-note-form" onSubmit={handleSave} className="space-y-3 text-xs">
        {/* Source Text + AI Generator Section (for new notes or retry) */}
        {!initialNote && (
          <div
            className={`p-2.5 rounded-xl border space-y-2 ${
              isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
            }`}
          >
            <div className="flex items-center justify-between">
              <label className={`text-[10px] font-bold uppercase ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Source Text (for AI Generation)
              </label>
              <span className={`text-[9px] font-mono ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                {sourceText.trim().length}/15000
              </span>
            </div>

            <textarea
              rows={3}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Paste or review selected webpage text (min 20 characters)..."
              className={`${inputClass} resize-y`}
            />

            {aiError && (
              <div className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 text-[11px] flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={isGenerating || sourceText.trim().length < 20}
              onClick={handleGenerateWithAI}
              style={{
                backgroundColor: `${accentColor}18`,
                borderColor: `${accentColor}45`,
                color: accentColor,
              }}
              className="w-full py-1.5 px-3 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generating Structured Notes...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{summary ? 'Regenerate Notes with AI' : 'Generate Revision Notes with AI'}</span>
                </>
              )}
            </button>
          </div>
        )}

        <SyllabusSuggestionBanner
          suggestion={syllabusSuggestion}
          currentSubjectId={subjectId}
          currentChapterId={chapterId}
          isDark={isDark}
          accentColor={accentColor}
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

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Note Title *
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Deadlock Prevention & Banker's Algorithm"
            className={inputClass}
          />
        </div>

        {/* Syllabus Subject & Chapter */}
        {syllabusSubjects.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Syllabus Subject
              </label>
              <select
                value={subjectId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setSubjectId(sid);
                  setChapterId('');
                  const matched = syllabusSubjects.find((s) => s.id === sid);
                  if (matched) setSubject(matched.name);
                }}
                className={inputClass}
              >
                <option value="">Custom / Unlinked</option>
                {syllabusSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Syllabus Chapter
              </label>
              <select
                value={chapterId}
                disabled={!subjectId || availableChapters.length === 0}
                onChange={(e) => setChapterId(e.target.value)}
                className={`${inputClass} disabled:opacity-50`}
              >
                <option value="">None</option>
                {availableChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Subject Name
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Operating Systems"
              className={inputClass}
            />
          </div>
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Topic
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Synchronization"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Summary
          </label>
          <textarea
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="High-yield summary..."
            className={`${inputClass} resize-y`}
          />
        </div>

        {/* Editable Structured Headings Preview */}
        {headings.length > 0 && (
          <div className="space-y-1.5">
            <label className={`block text-[11px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Structured Sections ({headings.length})
            </label>
            <div className="space-y-2">
              {headings.map((sec, idx) => (
                <div
                  key={idx}
                  className={`p-2 rounded-lg border space-y-1.5 ${
                    isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
                  }`}
                >
                  <input
                    type="text"
                    value={sec.heading}
                    onChange={(e) =>
                      setHeadings((prev) =>
                        prev.map((h, i) => (i === idx ? { ...h, heading: e.target.value } : h))
                      )
                    }
                    className={`${inputClass} font-bold`}
                  />
                  <textarea
                    rows={2}
                    value={(sec.points || []).join('\n')}
                    onChange={(e) =>
                      setHeadings((prev) =>
                        prev.map((h, i) =>
                          i === idx ? { ...h, points: linesToArray(e.target.value) } : h
                        )
                      )
                    }
                    className={`${inputClass} resize-none`}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Key Points (one per line)
          </label>
          <textarea
            rows={3}
            value={keyPointsText}
            onChange={(e) => setKeyPointsText(e.target.value)}
            placeholder={'Key point 1\nKey point 2'}
            className={`${inputClass} resize-y`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Definitions (Term: Definition, one per line)
          </label>
          <textarea
            rows={2}
            value={definitionsText}
            onChange={(e) => setDefinitionsText(e.target.value)}
            placeholder="Deadlock: Situation where processes wait indefinitely for each other"
            className={`${inputClass} resize-y`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Important Concepts (one per line)
          </label>
          <textarea
            rows={2}
            value={conceptsText}
            onChange={(e) => setConceptsText(e.target.value)}
            placeholder="Mutual exclusion, Hold and wait..."
            className={`${inputClass} resize-y`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Examples (one per line)
          </label>
          <textarea
            rows={2}
            value={examplesText}
            onChange={(e) => setExamplesText(e.target.value)}
            placeholder="Concrete example..."
            className={`${inputClass} resize-y`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Important Formulas (one per line)
          </label>
          <textarea
            rows={2}
            value={formulasText}
            onChange={(e) => setFormulasText(e.target.value)}
            placeholder="Need[i] = Max[i] - Allocation[i]"
            className={`${inputClass} font-mono resize-y`}
          />
        </div>
      </form>
    </Modal>
  );
};
