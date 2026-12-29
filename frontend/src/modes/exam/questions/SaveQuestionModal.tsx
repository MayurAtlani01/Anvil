import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, fieldClass, labelClass } from '@/panel/ui';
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
  onClose: () => void;
  onSubmit: (question: ExamBankQuestion) => Promise<void>;
}

export const SaveQuestionModal: React.FC<SaveQuestionModalProps> = ({
  isOpen,
  initialQuestion,
  prefillSelection,
  syllabusSubjects,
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
    [syllabusSubjects, prefillSelection, initialQuestion],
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

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialQuestion ? 'Edit question' : 'Add question'}
      footer={
        <>
          <Button
            kind="main"
            className="flex-1"
            type="submit"
            form="anvil-exam-question-bank-form"
            disabled={isSaving || !questionText.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="anvil-exam-question-bank-form" onSubmit={handleSave} className="space-y-4">
        <label className={labelClass}>
          Question
          <textarea
            rows={4}
            autoFocus
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            className={`${fieldClass} resize-y`}
          />
        </label>

        {/* Source URL Banner */}
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-sm text-soft truncate hover:text-ink"
          >
            From <span className="font-bold text-accent">{sourceTitle || sourceUrl}</span>
          </a>
        )}

        {/* Syllabus Suggestion Banner */}
        <SyllabusSuggestionBanner
          suggestion={syllabusSuggestion}
          currentSubjectId={subjectId}
          currentChapterId={chapterId}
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
        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            Subject
            <select
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setChapterId('');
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

        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            Topic
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Deadlocks"
              className={fieldClass}
            />
          </label>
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
        </div>

        {/* 1-5 Star How hard for me */}
        <div className="flex items-center justify-between">
          <span className={labelClass}>How hard for me</span>
          <StarRating value={personalRating} onChange={setPersonalRating} size="md" />
        </div>

        {/* Optional Known Exam Source / Year */}
        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>
            Exam
            <input
              type="text"
              value={examSourceName}
              onChange={(e) => setExamSourceName(e.target.value)}
              placeholder="e.g. GATE CS"
              className={fieldClass}
            />
          </label>
          <label className={labelClass}>
            Year
            <input
              type="number"
              min={1950}
              max={2100}
              value={examYear}
              onChange={(e) => setExamYear(e.target.value)}
              placeholder="e.g. 2024"
              className={fieldClass}
            />
          </label>
        </div>

        <label className={labelClass}>
          Tags
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="numerical, important, tricky"
            className={fieldClass}
          />
        </label>

        <label className={labelClass}>
          My note
          <textarea
            rows={2}
            value={personalNotes}
            onChange={(e) => setPersonalNotes(e.target.value)}
            className={`${fieldClass} resize-none`}
          />
        </label>

        <label className={labelClass}>
          Answer
          <textarea
            rows={2}
            value={solutionText}
            onChange={(e) => setSolutionText(e.target.value)}
            className={`${fieldClass} resize-none`}
          />
        </label>

        {!prefillSelection && (
          <label className={labelClass}>
            Link
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://..."
              className={`${fieldClass} font-mono`}
            />
          </label>
        )}
      </form>
    </Modal>
  );
};
