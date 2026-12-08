import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { DifficultyLevel, ExamBankQuestion, SyllabusSubject } from '@/types';
import { StarRating } from './StarRating';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';
import { SyllabusSuggestionBanner } from '../components/SyllabusSuggestionBanner';

interface SaveQuestionModalProps {
  isOpen: boolean;
  initialQuestion?: ExamBankQuestion | null;
  prefillSelection?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  syllabusSubjects: SyllabusSubject[];
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onClose: () => void;
  onSubmit: (question: ExamBankQuestion) => Promise<void>;
}

export const SaveQuestionModal: React.FC<SaveQuestionModalProps> = ({
  isOpen,
  initialQuestion,
  prefillSelection,
  syllabusSubjects,
  isDark,
  accentColor,
  contrastText,
  onClose,
  onSubmit,
}) => {
  const [questionText, setQuestionText] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [personalRating, setPersonalRating] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [examYear, setExamYear] = useState('');
  const [examSourceName, setExamSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [personalNotes, setPersonalNotes] = useState('');
  const [solutionText, setSolutionText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  const syllabusSuggestion = useMemo(
    () =>
      prefillSelection && !initialQuestion
        ? suggestSyllabusMatch(syllabusSubjects, prefillSelection)
        : { confidence: 'none' as const },
    [syllabusSubjects, prefillSelection, initialQuestion]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (initialQuestion) {
      setQuestionText(initialQuestion.questionText);
      setSubjectId(initialQuestion.subjectId || '');
      setChapterId(initialQuestion.chapterId || '');
      setTopic(initialQuestion.topic || '');
      setDifficulty(initialQuestion.difficulty);
      setPersonalRating(initialQuestion.personalRating);
      setExamYear(initialQuestion.examYear ? String(initialQuestion.examYear) : '');
      setExamSourceName(initialQuestion.examSourceName || '');
      setSourceUrl(initialQuestion.sourceUrl || '');
      setSourceTitle(initialQuestion.sourceTitle || '');
      setTagsInput(initialQuestion.tags.join(', '));
      setPersonalNotes(initialQuestion.personalNotes || '');
      setSolutionText(initialQuestion.solutionText || '');
    } else {
      const match = prefillSelection
        ? suggestSyllabusMatch(subjectsRef.current, prefillSelection)
        : { confidence: 'none' as const };
      setQuestionText(prefillSelection?.text || '');
      if (match.confidence === 'high' && match.subjectId) {
        setSubjectId(match.subjectId);
        setChapterId(match.chapterId || '');
        setTopic(match.chapterTitle || '');
      } else {
        setSubjectId('');
        setChapterId('');
        setTopic('');
      }
      setDifficulty('medium');
      setPersonalRating(3);
      setExamYear('');
      setExamSourceName('');
      setSourceUrl(prefillSelection?.url || '');
      setSourceTitle(prefillSelection?.title || '');
      setTagsInput('');
      setPersonalNotes('');
      setSolutionText('');
    }
    setIsSaving(false);
  }, [isOpen, initialQuestion, prefillSelection]);

  const selectedSubject = syllabusSubjects.find((s) => s.id === subjectId);
  const availableChapters = selectedSubject?.chapters || [];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionText.trim() || isSaving) return;
    setIsSaving(true);
    try {
      const selectedChapter = availableChapters.find((c) => c.id === chapterId);
      const parsedYear = examYear.trim() ? Number(examYear.trim()) : undefined;
      const validYear =
        parsedYear && Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2100
          ? parsedYear
          : undefined;

      const now = new Date().toISOString();
      const payload: ExamBankQuestion = {
        id: initialQuestion?.id || `qb_${Date.now()}`,
        questionText: questionText.trim(),
        subjectId: selectedSubject?.id || undefined,
        subjectName: selectedSubject?.name || initialQuestion?.subjectName || undefined,
        chapterId: selectedChapter?.id || undefined,
        chapterTitle: selectedChapter?.title || initialQuestion?.chapterTitle || undefined,
        topic: topic.trim() || undefined,
        difficulty,
        personalRating,
        examYear: validYear,
        examSourceName: examSourceName.trim() || undefined,
        sourceUrl: sourceUrl.trim() || undefined,
        sourceTitle: sourceTitle.trim() || undefined,
        tags: tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        personalNotes: personalNotes.trim() || undefined,
        solutionText: solutionText.trim() || undefined,
        createdAt: initialQuestion?.createdAt || now,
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
      title={initialQuestion ? 'Edit Saved Question' : 'Save to Personal Question Bank'}
      description={
        prefillSelection
          ? 'Review and edit the captured webpage selection before saving.'
          : 'Add a practice question with tags, rating, and personal notes.'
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
            form="anvil-exam-question-bank-form"
            disabled={isSaving || !questionText.trim()}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{initialQuestion ? 'Save Changes' : 'Save Question'}</span>
          </button>
        </>
      }
    >
      <form id="anvil-exam-question-bank-form" onSubmit={handleSave} className="space-y-3 text-xs">
        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Question Text *
          </label>
          <textarea
            rows={4}
            autoFocus
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            placeholder="Edit or write the full exam question..."
            className={`${inputClass} resize-y`}
          />
        </div>

        {/* Source URL Banner */}
        {sourceUrl && (
          <div
            className={`p-2 rounded-lg border flex items-center justify-between gap-2 text-[10px] ${
              isDark ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]' : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#4B5563]'
            }`}
          >
            <span className="truncate">Source: {sourceTitle || sourceUrl}</span>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: accentColor }}
              className="shrink-0 inline-flex items-center gap-0.5 font-semibold"
            >
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {/* Syllabus Suggestion Banner */}
        <SyllabusSuggestionBanner
          suggestion={syllabusSuggestion}
          currentSubjectId={subjectId}
          currentChapterId={chapterId}
          isDark={isDark}
          accentColor={accentColor}
          onApply={(sid, cid) => {
            setSubjectId(sid);
            setChapterId(cid || '');
            if (cid && !topic.trim()) {
              const ch = syllabusSubjects.find((s) => s.id === sid)?.chapters.find((c) => c.id === cid);
              if (ch) setTopic(ch.title);
            }
          }}
        />

        {/* Syllabus Subject & Chapter */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Subject
            </label>
            <select
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setChapterId('');
              }}
              className={inputClass}
            >
              <option value="">Unassigned</option>
              {syllabusSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Chapter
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

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Topic (Optional)
            </label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Deadlocks"
              className={inputClass}
            />
          </div>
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
        </div>

        {/* 1-5 Star Personal Difficulty Rating */}
        <div className="flex items-center justify-between p-2 rounded-lg border border-zinc-200/60 dark:border-zinc-800">
          <span className={`text-[11px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Personal Difficulty Rating
          </span>
          <StarRating value={personalRating} onChange={setPersonalRating} size="md" />
        </div>

        {/* Optional Known Exam Source / Year */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Exam Source (Optional)
            </label>
            <input
              type="text"
              value={examSourceName}
              onChange={(e) => setExamSourceName(e.target.value)}
              placeholder="e.g. GATE CS"
              className={inputClass}
            />
          </div>
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Exam Year (Optional)
            </label>
            <input
              type="number"
              min={1950}
              max={2100}
              value={examYear}
              onChange={(e) => setExamYear(e.target.value)}
              placeholder="e.g. 2024"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Tags (comma-separated)
          </label>
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="numerical, important, tricky"
            className={inputClass}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Personal Notes (Optional)
          </label>
          <textarea
            rows={2}
            value={personalNotes}
            onChange={(e) => setPersonalNotes(e.target.value)}
            placeholder="Watch out for edge cases or formula assumptions..."
            className={`${inputClass} resize-none`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Answer / Solution (Optional)
          </label>
          <textarea
            rows={2}
            value={solutionText}
            onChange={(e) => setSolutionText(e.target.value)}
            placeholder="Your reference answer or derivation..."
            className={`${inputClass} resize-none`}
          />
        </div>

        {!prefillSelection && (
          <div>
            <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Source URL (Optional)
            </label>
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://..."
              className={`${inputClass} font-mono`}
            />
          </div>
        )}
      </form>
    </Modal>
  );
};
