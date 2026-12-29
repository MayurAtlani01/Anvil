import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { Button, IconButton, fieldClass, labelClass } from '@/panel/ui';
import { Modal } from '@/components/Modal';
import { DifficultyLevel, ExtractedFormulaCandidate, Formula, SyllabusSubject } from '@/types';
import { extractFormulasFromText } from '../utils/contentExtractors';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';
import { SyllabusSuggestionBanner } from '../components/SyllabusSuggestionBanner';
import { FormulaText } from '@/components/MathText';
import { readFormulasFromFile } from '@/services/api/examAi';
import { isLatex } from '@/utils/mathText';

interface FormulaEditorModalProps {
  isOpen: boolean;
  initialFormula?: Formula | null;
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  syllabusSubjects: SyllabusSubject[];
  onClose: () => void;
  onSubmit: (formula: Formula) => Promise<void>;
  onSaveMultiple?: (formulas: Formula[]) => Promise<void>;
  onSaveAsNoteFallback?: (capture: { text: string; url?: string; title?: string }) => void;
}

export const FormulaEditorModal: React.FC<FormulaEditorModalProps> = ({
  isOpen,
  initialFormula,
  prefillCapture,
  syllabusSubjects,
  onClose,
  onSubmit,
  onSaveMultiple,
  onSaveAsNoteFallback,
}) => {
  const [name, setName] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [expression, setExpression] = useState('');
  const [explanation, setExplanation] = useState('');
  const [example, setExample] = useState('');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [tagsInput, setTagsInput] = useState('');
  const [variables, setVariables] = useState<Array<{ symbol: string; meaning: string }>>([]);

  // Multi-formula extraction state
  const [extractedCandidates, setExtractedCandidates] = useState<ExtractedFormulaCandidate[]>([]);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<Set<string>>(new Set());
  const [activeCandidateId, setActiveCandidateId] = useState<string | null>(null);
  const [noFormulaNotice, setNoFormulaNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const readRun = useRef(0);
  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  const syllabusSuggestion = useMemo(
    () =>
      prefillCapture && !initialFormula
        ? suggestSyllabusMatch(syllabusSubjects, prefillCapture)
        : { confidence: 'none' as const },
    [syllabusSubjects, prefillCapture, initialFormula],
  );

  const applyCandidateToFields = (candidate: ExtractedFormulaCandidate) => {
    setActiveCandidateId(candidate.id);
    setName(candidate.name || '');
    setExpression(candidate.expression || '');
    setExplanation(candidate.explanation || '');
    setExample(candidate.example || '');
    setVariables(
      candidate.variables.length > 0
        ? candidate.variables.map((v) => ({ ...v }))
        : [{ symbol: '', meaning: '' }],
    );
  };

  const readFile = async (file: File) => {
    const run = ++readRun.current;
    setIsReading(true);
    setNoFormulaNotice(null);
    try {
      const found = await readFormulasFromFile(file);
      if (run !== readRun.current) return;
      if (found.length === 0) {
        setNoFormulaNotice('No formula found in this file.');
        return;
      }
      const candidates = found.map((f, idx) => ({
        id: `file_${run}_${idx}`,
        name: f.name,
        expression: f.formula,
        variables: f.variables,
        explanation: f.explanation,
        example: '',
      }));
      setExtractedCandidates(candidates);
      setSelectedCandidateIds(new Set(candidates.map((c) => c.id)));
      applyCandidateToFields(candidates[0]);
    } catch (err) {
      if (run === readRun.current) {
        setNoFormulaNotice(err instanceof Error ? err.message : 'This file could not be read.');
      }
    } finally {
      if (run === readRun.current) setIsReading(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const photo = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
    if (!photo || initialFormula || isReading) return;
    e.preventDefault();
    void readFile(photo);
  };

  useEffect(() => {
    readRun.current++;
    setIsReading(false);
    if (!isOpen) return;
    setIsSaving(false);
    setNoFormulaNotice(null);
    setExtractedCandidates([]);
    setSelectedCandidateIds(new Set());
    setActiveCandidateId(null);

    if (initialFormula) {
      setName(initialFormula.name || '');
      setSubjectId(initialFormula.subjectId || '');
      setChapterId(initialFormula.chapterId || '');
      setSubject(initialFormula.subject || '');
      setTopic(initialFormula.topic || '');
      setExpression(initialFormula.formula || '');
      setExplanation(initialFormula.explanation || '');
      setExample(initialFormula.example || '');
      setDifficulty(initialFormula.difficulty || 'medium');
      setTagsInput((initialFormula.tags || []).join(', '));
      setVariables(
        initialFormula.variables && initialFormula.variables.length > 0
          ? initialFormula.variables.map((v) => ({ ...v }))
          : [{ symbol: '', meaning: '' }],
      );
      return;
    }

    if (prefillCapture && prefillCapture.text.trim()) {
      const result = extractFormulasFromText(prefillCapture.text, prefillCapture.title);
      const match = suggestSyllabusMatch(subjectsRef.current, prefillCapture);

      if (match.confidence === 'high' && match.subjectId) {
        setSubjectId(match.subjectId);
        setSubject(match.subjectName || '');
        setChapterId(match.chapterId || '');
        setTopic(match.chapterTitle || '');
      } else {
        setSubjectId('');
        setChapterId('');
        setSubject('');
        setTopic('');
      }
      setDifficulty('medium');
      setTagsInput('');

      if (result.hasIdentifiableFormula && result.formulas.length > 0) {
        setExtractedCandidates(result.formulas);
        setSelectedCandidateIds(new Set(result.formulas.map((f) => f.id)));
        applyCandidateToFields(result.formulas[0]);
      } else {
        setNoFormulaNotice(
          result.reason ||
            'No identifiable formula found in selection. You can enter one manually or save as a Revision Note.',
        );
        setName(prefillCapture.title ? prefillCapture.title.slice(0, 60) : '');
        setExpression('');
        setExplanation(prefillCapture.text.trim().slice(0, 400));
        setExample('');
        setVariables([{ symbol: '', meaning: '' }]);
      }
      return;
    }

    // Manual blank form
    setName('');
    setSubjectId('');
    setChapterId('');
    setSubject('');
    setTopic('');
    setExpression('');
    setExplanation('');
    setExample('');
    setDifficulty('medium');
    setTagsInput('');
    setVariables([{ symbol: '', meaning: '' }]);
  }, [isOpen, initialFormula, prefillCapture]);

  const selectedSyllabusSubject = syllabusSubjects.find((s) => s.id === subjectId);
  const availableChapters = selectedSyllabusSubject?.chapters || [];

  const handleSubjectSelect = (newSubjectId: string) => {
    setSubjectId(newSubjectId);
    setChapterId('');
    const matched = syllabusSubjects.find((s) => s.id === newSubjectId);
    if (matched) {
      setSubject(matched.name);
    }
  };

  const handleChapterSelect = (newChapterId: string) => {
    setChapterId(newChapterId);
    const matchedCh = availableChapters.find((c) => c.id === newChapterId);
    if (matchedCh && !topic.trim()) {
      setTopic(matchedCh.title);
    }
  };

  const handleAddVariable = () => {
    setVariables((prev) => [...prev, { symbol: '', meaning: '' }]);
  };

  const handleUpdateVariable = (idx: number, field: 'symbol' | 'meaning', value: string) => {
    setVariables((prev) => prev.map((v, i) => (i === idx ? { ...v, [field]: value } : v)));
  };

  const handleRemoveVariable = (idx: number) => {
    setVariables((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildFormulaRecord = (override?: ExtractedFormulaCandidate, offset = 0): Formula => {
    const cleanedVariables = (override ? override.variables : variables)
      .map((v) => ({ symbol: v.symbol.trim(), meaning: v.meaning.trim() }))
      .filter((v) => v.symbol.length > 0 && v.meaning.length > 0);

    const cleanedTags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const resolvedSubject = selectedSyllabusSubject?.name || subject.trim() || 'General';
    const resolvedTopic = topic.trim() || availableChapters.find((c) => c.id === chapterId)?.title || 'Core';

    const now = new Date().toISOString();
    return {
      id: initialFormula?.id || `f_user_${Date.now()}_${offset}`,
      name: (override ? override.name || override.expression.slice(0, 40) : name).trim(),
      subject: resolvedSubject,
      topic: resolvedTopic,
      subjectId: subjectId || undefined,
      chapterId: chapterId || undefined,
      formula: (override ? override.expression : expression).trim(),
      explanation: (override ? override.explanation : explanation).trim(),
      variables: cleanedVariables,
      example: (override ? override.example : example).trim(),
      difficulty,
      tags: cleanedTags,
      createdAt: initialFormula?.createdAt || now,
      updatedAt: now,
      isLibrary: false,
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !expression.trim() || isSaving) return;

    setIsSaving(true);
    try {
      const payload = buildFormulaRecord();
      await onSubmit(payload);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAllChecked = async () => {
    if (!onSaveMultiple || isSaving) return;
    const chosen = extractedCandidates.filter((c) => selectedCandidateIds.has(c.id));
    if (chosen.length === 0) return;
    setIsSaving(true);
    try {
      const batch = chosen.map((c, idx) =>
        c.id === activeCandidateId ? buildFormulaRecord(undefined, idx) : buildFormulaRecord(c, idx),
      );
      await onSaveMultiple(batch);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialFormula ? 'Edit formula' : 'Add formula'}
      footer={
        <>
          {extractedCandidates.length > 1 && onSaveMultiple && selectedCandidateIds.size > 1 && (
            <Button disabled={isSaving} onClick={handleSaveAllChecked}>
              Save {selectedCandidateIds.size}
            </Button>
          )}

          <Button
            kind="main"
            className="flex-1"
            type="submit"
            form="anvil-exam-formula-form"
            disabled={isSaving || !name.trim() || !expression.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="anvil-exam-formula-form" onSubmit={handleSave} onPaste={handlePaste} className="space-y-4">
        {!initialFormula && (
          <>
            <Button
              className="w-full"
              icon={isReading ? Loader2 : ImagePlus}
              disabled={isReading}
              onClick={() => fileInputRef.current?.click()}
            >
              {isReading ? 'Reading...' : 'From Photo or PDF'}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Photo or PDF with formulas"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void readFile(file);
              }}
            />
          </>
        )}
        {/* No Identifiable Formula Warning + Revision Note Fallback */}
        {noFormulaNotice && (
          <div className="rounded-xl bg-raised p-4 space-y-3">
            <p className="text-sm">{noFormulaNotice}</p>
            {prefillCapture && onSaveAsNoteFallback && (
              <Button
                onClick={() => {
                  onClose();
                  onSaveAsNoteFallback(prefillCapture);
                }}
              >
                Save as Note
              </Button>
            )}
          </div>
        )}

        {/* Multiple Formulas Detected Selector */}
        {extractedCandidates.length > 1 && (
          <div>
            <p className="mb-2 text-sm font-bold">{extractedCandidates.length} formulas found</p>
            <div className="space-y-1.5 max-h-60 overflow-y-auto">
              {extractedCandidates.map((cand) => {
                const checked = selectedCandidateIds.has(cand.id);
                const isActive = activeCandidateId === cand.id;
                return (
                  <div
                    key={cand.id}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-sm ${isActive ? 'border-accent' : 'border-line'}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedCandidateIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(cand.id)) next.delete(cand.id);
                          else next.add(cand.id);
                          return next;
                        });
                      }}
                      className="w-4 h-4 accent-accent shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => applyCandidateToFields(cand)}
                      className="flex-1 text-left min-w-0 overflow-hidden"
                    >
                      {cand.name && <span className="block font-bold">{cand.name}</span>}
                      <FormulaText formula={cand.expression} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Syllabus Match Suggestion */}
        <SyllabusSuggestionBanner
          suggestion={syllabusSuggestion}
          currentSubjectId={subjectId}
          currentChapterId={chapterId}
          onApply={(sid, cid) => {
            handleSubjectSelect(sid);
            if (cid) {
              setChapterId(cid);
              const ch = syllabusSubjects.find((s) => s.id === sid)?.chapters.find((c) => c.id === cid);
              if (ch && !topic.trim()) setTopic(ch.title);
            }
          }}
        />

        <label className={labelClass}>
          Name
          <input
            type="text"
            autoFocus={!prefillCapture}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Bayes' Theorem"
            className={fieldClass}
          />
        </label>

        {/* From syllabus & Chapter Link */}
        {syllabusSubjects.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              From syllabus
              <select
                value={subjectId}
                onChange={(e) => handleSubjectSelect(e.target.value)}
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
                disabled={!subjectId}
                onChange={(e) => handleChapterSelect(e.target.value)}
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
              placeholder="e.g. Probability"
              className={fieldClass}
            />
          </label>
          <label className={labelClass}>
            Topic
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Conditional Probability"
              className={fieldClass}
            />
          </label>
        </div>

        <label className={labelClass}>
          Formula
          <textarea
            rows={2}
            value={expression}
            onChange={(e) => setExpression(e.target.value)}
            placeholder="e.g. P(A|B) = [P(B|A) * P(A)] / P(B)"
            className={`${fieldClass} font-mono`}
          />
        </label>
        {isLatex(expression) && (
          <div className="!mt-2 px-4 py-2 rounded-xl bg-raised text-accent">
            <FormulaText formula={expression} />
          </div>
        )}

        {/* Variable Explanations */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className={labelClass}>Symbols</span>
            <button type="button" onClick={handleAddVariable} className="text-sm font-bold text-accent">
              Add
            </button>
          </div>

          <div className="space-y-1.5">
            {variables.map((v, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={v.symbol}
                  onChange={(e) => handleUpdateVariable(idx, 'symbol', e.target.value)}
                  aria-label="Symbol"
                  placeholder="x"
                  className={`${fieldClass} !w-24 shrink-0 font-mono`}
                />
                <input
                  type="text"
                  value={v.meaning}
                  onChange={(e) => handleUpdateVariable(idx, 'meaning', e.target.value)}
                  aria-label="Meaning"
                  placeholder="meaning"
                  className={fieldClass}
                />
                <IconButton
                  icon={X}
                  label="Remove"
                  className="mt-1.5 -mr-2"
                  onClick={() => handleRemoveVariable(idx)}
                />
              </div>
            ))}
          </div>
        </div>

        <label className={labelClass}>
          What it means
          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            className={`${fieldClass} resize-none`}
          />
        </label>

        <label className={labelClass}>
          Example
          <textarea
            rows={2}
            value={example}
            onChange={(e) => setExample(e.target.value)}
            className={`${fieldClass} resize-none`}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            Difficulty
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
              className={fieldClass}
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
          <label className={labelClass}>
            Tags
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="exam, high-yield"
              className={fieldClass}
            />
          </label>
        </div>
      </form>
    </Modal>
  );
};
