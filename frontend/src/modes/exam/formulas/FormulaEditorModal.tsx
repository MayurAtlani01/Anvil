import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileCheck2,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { Modal } from '@/components/Modal';
import {
  DifficultyLevel,
  ExtractedFormulaCandidate,
  Formula,
  SyllabusSubject,
} from '@/types';
import { extractFormulasFromText } from '../utils/contentExtractors';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';
import { SyllabusSuggestionBanner } from '../components/SyllabusSuggestionBanner';

interface FormulaEditorModalProps {
  isOpen: boolean;
  initialFormula?: Formula | null;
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
  onSubmit: (formula: Formula) => Promise<void>;
  onSaveMultiple?: (formulas: Formula[]) => Promise<void>;
  onSaveAsNoteFallback?: (capture: { text: string; url?: string; title?: string }) => void;
}

export const FormulaEditorModal: React.FC<FormulaEditorModalProps> = ({
  isOpen,
  initialFormula,
  prefillCapture,
  syllabusSubjects,
  isDark,
  accentColor,
  contrastText,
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
  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  const syllabusSuggestion = useMemo(
    () =>
      prefillCapture && !initialFormula
        ? suggestSyllabusMatch(syllabusSubjects, prefillCapture)
        : { confidence: 'none' as const },
    [syllabusSubjects, prefillCapture, initialFormula]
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
        : [{ symbol: '', meaning: '' }]
    );
  };

  useEffect(() => {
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
          : [{ symbol: '', meaning: '' }]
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
            'No identifiable formula found in selection. You can enter one manually or save as a Revision Note.'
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
    setVariables((prev) =>
      prev.map((v, i) => (i === idx ? { ...v, [field]: value } : v))
    );
  };

  const handleRemoveVariable = (idx: number) => {
    setVariables((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildFormulaRecord = (
    override?: ExtractedFormulaCandidate,
    offset = 0
  ): Formula => {
    const cleanedVariables = (override ? override.variables : variables)
      .map((v) => ({ symbol: v.symbol.trim(), meaning: v.meaning.trim() }))
      .filter((v) => v.symbol.length > 0 && v.meaning.length > 0);

    const cleanedTags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const resolvedSubject =
      selectedSyllabusSubject?.name || subject.trim() || 'General';
    const resolvedTopic =
      topic.trim() ||
      availableChapters.find((c) => c.id === chapterId)?.title ||
      'Core';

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
        c.id === activeCandidateId
          ? buildFormulaRecord(undefined, idx)
          : buildFormulaRecord(c, idx)
      );
      await onSaveMultiple(batch);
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
      title={
        initialFormula
          ? 'Edit Formula'
          : prefillCapture
          ? 'Extract & Preview Formula'
          : 'Add Personal Formula'
      }
      description={
        prefillCapture
          ? 'Detected expression and context from your webpage selection.'
          : 'Store expressions, variable meanings, and worked examples.'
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

          {extractedCandidates.length > 1 && onSaveMultiple && selectedCandidateIds.size > 1 && (
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSaveAllChecked}
              className={`px-3 py-1.5 text-xs font-bold rounded border flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] hover:bg-[#1E2126]'
                  : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] hover:bg-[#F3F4F6]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Save {selectedCandidateIds.size} Selected</span>
            </button>
          )}

          <button
            type="submit"
            form="anvil-exam-formula-form"
            disabled={isSaving || !name.trim() || !expression.trim()}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{initialFormula ? 'Save Changes' : 'Save Formula'}</span>
          </button>
        </>
      }
    >
      <form id="anvil-exam-formula-form" onSubmit={handleSave} className="space-y-3 text-xs">
        {/* No Identifiable Formula Warning + Revision Note Fallback */}
        {noFormulaNotice && (
          <div className="p-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 space-y-2">
            <div className="flex items-start gap-2 text-[11px] text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{noFormulaNotice}</span>
            </div>
            {prefillCapture && onSaveAsNoteFallback && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSaveAsNoteFallback(prefillCapture);
                }}
                style={{
                  backgroundColor: `${accentColor}20`,
                  borderColor: `${accentColor}45`,
                  color: accentColor,
                }}
                className="w-full py-1.5 px-2.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>Save Selection as Revision Note Instead</span>
              </button>
            )}
          </div>
        )}

        {/* Multiple Formulas Detected Selector */}
        {extractedCandidates.length > 1 && (
          <div
            className={`p-2.5 rounded-xl border space-y-1.5 ${
              isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wide" style={{ color: accentColor }}>
              {extractedCandidates.length} Formulas Detected — Select to Edit or Batch Save
            </div>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {extractedCandidates.map((cand) => {
                const checked = selectedCandidateIds.has(cand.id);
                const isActive = activeCandidateId === cand.id;
                return (
                  <div
                    key={cand.id}
                    className={`flex items-center gap-2 p-1.5 rounded-lg border text-[11px] ${
                      isActive
                        ? isDark
                          ? 'bg-[#17191C] border-[#40454C]'
                          : 'bg-[#FFFFFF] border-[#9CA3AF]'
                        : isDark
                        ? 'border-[#202327]'
                        : 'border-[#E5E7EB]'
                    }`}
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
                      className="cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => applyCandidateToFields(cand)}
                      className="flex-1 text-left min-w-0 truncate font-mono cursor-pointer"
                    >
                      {cand.name ? `${cand.name}: ` : ''}
                      {cand.expression}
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
          isDark={isDark}
          accentColor={accentColor}
          onApply={(sid, cid) => {
            handleSubjectSelect(sid);
            if (cid) {
              setChapterId(cid);
              const ch = syllabusSubjects
                .find((s) => s.id === sid)
                ?.chapters.find((c) => c.id === cid);
              if (ch && !topic.trim()) setTopic(ch.title);
            }
          }}
        />

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Formula Title *
          </label>
          <input
            type="text"
            autoFocus={!prefillCapture}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Bayes' Theorem"
            className={inputClass}
          />
        </div>

        {/* Syllabus Subject & Chapter Link */}
        {syllabusSubjects.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Syllabus Subject
              </label>
              <select
                value={subjectId}
                onChange={(e) => handleSubjectSelect(e.target.value)}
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
                disabled={!subjectId}
                onChange={(e) => handleChapterSelect(e.target.value)}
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
              placeholder="e.g. Probability"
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
              placeholder="e.g. Conditional Probability"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Mathematical Expression *
          </label>
          <input
            type="text"
            value={expression}
            onChange={(e) => setExpression(e.target.value)}
            placeholder="e.g. P(A|B) = [P(B|A) * P(A)] / P(B)"
            className={`${inputClass} font-mono`}
          />
        </div>

        {/* Variable Explanations */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className={`text-[11px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Variables & Symbols
            </label>
            <button
              type="button"
              onClick={handleAddVariable}
              style={{ color: accentColor }}
              className="text-[10px] font-bold flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add Variable</span>
            </button>
          </div>

          <div className="space-y-1.5">
            {variables.map((v, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={v.symbol}
                  onChange={(e) => handleUpdateVariable(idx, 'symbol', e.target.value)}
                  placeholder="Symbol (e.g. P(A))"
                  className={`${inputClass} w-28 font-mono`}
                />
                <input
                  type="text"
                  value={v.meaning}
                  onChange={(e) => handleUpdateVariable(idx, 'meaning', e.target.value)}
                  placeholder="Meaning (e.g. Prior probability of A)"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => handleRemoveVariable(idx)}
                  className="p-1 text-[#73767C] hover:text-rose-500 cursor-pointer shrink-0"
                  title="Remove variable"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Conceptual Explanation
          </label>
          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="When to apply this formula and key intuition..."
            className={`${inputClass} resize-none`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Worked Example
          </label>
          <textarea
            rows={2}
            value={example}
            onChange={(e) => setExample(e.target.value)}
            placeholder="Step-by-step numerical or conceptual example..."
            className={`${inputClass} resize-none`}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Difficulty
            </label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
              className={inputClass}
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="exam, high-yield"
              className={inputClass}
            />
          </div>
        </div>
      </form>
    </Modal>
  );
};
