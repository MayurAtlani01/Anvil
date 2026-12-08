import React from 'react';
import { ChevronDown, ChevronRight, Plus, Pencil, Trash2, BookOpen } from 'lucide-react';
import { SyllabusChapter, SyllabusSubject, SyllabusTopic } from '@/types';
import { calculateSubjectProgress } from './progressUtils';
import { ChapterAccordion } from './ChapterAccordion';

interface SubjectCardProps {
  subject: SyllabusSubject;
  isExpanded: boolean;
  expandedChapterIds: Set<string>;
  topicFilter: 'all' | 'pending' | 'completed';
  searchQuery: string;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onToggleSubjectExpand: () => void;
  onToggleChapterExpand: (chapterId: string) => void;
  onEditSubject: () => void;
  onDeleteSubject: () => void;
  onAddChapter: () => void;
  onEditChapter: (chapter: SyllabusChapter) => void;
  onDeleteChapter: (chapter: SyllabusChapter) => void;
  onMoveChapter: (chapterId: string, direction: 'up' | 'down') => void;
  onAddTopic: (chapterId: string) => void;
  onEditTopic: (chapterId: string, topic: SyllabusTopic) => void;
  onDeleteTopic: (chapterId: string, topicId: string) => void;
  onToggleTopic: (chapterId: string, topicId: string) => void;
}

export const SubjectCard: React.FC<SubjectCardProps> = ({
  subject,
  isExpanded,
  expandedChapterIds,
  topicFilter,
  searchQuery,
  isDark,
  accentColor,
  contrastText,
  onToggleSubjectExpand,
  onToggleChapterExpand,
  onEditSubject,
  onDeleteSubject,
  onAddChapter,
  onEditChapter,
  onDeleteChapter,
  onMoveChapter,
  onAddTopic,
  onEditTopic,
  onDeleteTopic,
  onToggleTopic,
}) => {
  const progress = calculateSubjectProgress(subject);
  const sq = searchQuery.trim().toLowerCase();

  const visibleChapters = subject.chapters.filter((ch) => {
    if (!sq) {
      if (topicFilter === 'all') return true;
      return ch.topics.some((t) => (topicFilter === 'pending' ? !t.completed : t.completed));
    }
    const matchesSubject =
      subject.name.toLowerCase().includes(sq) ||
      (subject.code && subject.code.toLowerCase().includes(sq));
    if (matchesSubject) return true;
    const matchesChapter = ch.title.toLowerCase().includes(sq);
    const matchesTopic = ch.topics.some(
      (t) => t.title.toLowerCase().includes(sq) || (t.notes && t.notes.toLowerCase().includes(sq))
    );
    return matchesChapter || matchesTopic;
  });

  return (
    <div
      className={`anvil-exam-syllabus-card rounded-xl border p-3 space-y-2.5 ${
        isDark
          ? 'bg-[#111315] border-[#292C30]'
          : 'bg-[#F9FAFB] border-[#E5E7EB]'
      }`}
    >
      {/* Subject Header */}
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onToggleSubjectExpand}
          className="flex items-start gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          <div
            className="w-6 h-6 rounded-lg flex items-center justify-center border shrink-0 mt-0.5"
            style={{
              backgroundColor: `${accentColor}16`,
              borderColor: `${accentColor}35`,
              color: accentColor,
            }}
          >
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className={`text-xs font-bold leading-snug ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                {subject.name}
              </h4>
              {subject.code && (
                <span
                  className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded border"
                  style={{
                    backgroundColor: `${accentColor}16`,
                    borderColor: `${accentColor}30`,
                    color: accentColor,
                  }}
                >
                  {subject.code}
                </span>
              )}
            </div>
            {subject.description && (
              <p className={`text-[10px] mt-0.5 leading-snug ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                {subject.description}
              </p>
            )}
          </div>
        </button>

        {/* Subject Actions */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onAddChapter}
            title="Add chapter"
            style={{ color: accentColor }}
            className={`px-1.5 py-1 rounded text-[10px] font-semibold flex items-center gap-0.5 transition-colors cursor-pointer ${
              isDark ? 'hover:bg-[#17191C]' : 'hover:bg-[#E5E7EB]/60'
            }`}
          >
            <Plus className="w-3 h-3" />
            <span>Chapter</span>
          </button>
          <button
            type="button"
            onClick={onEditSubject}
            title="Edit subject"
            className={`p-1 rounded transition-colors cursor-pointer ${
              isDark
                ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#17191C]'
                : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]/60'
            }`}
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onDeleteSubject}
            title="Delete subject"
            className="p-1 rounded text-[#73767C] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Subject Progress Summary */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className={isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}>
            {subject.chapters.length} {subject.chapters.length === 1 ? 'chapter' : 'chapters'} •{' '}
            {progress.completed}/{progress.total} topics completed
          </span>
          <span className="font-mono font-bold" style={{ color: accentColor }}>
            {progress.percentage}%
          </span>
        </div>
        <div
          className="anvil-exam-progress-track"
          style={{ backgroundColor: isDark ? '#17191C' : '#E5E7EB' }}
        >
          <div
            className="anvil-exam-progress-fill"
            style={{
              width: `${progress.percentage}%`,
              backgroundColor: accentColor,
            }}
          />
        </div>
      </div>

      {/* Chapters List */}
      {isExpanded && (
        <div className="space-y-2 pt-1">
          {subject.chapters.length === 0 ? (
            <div
              className={`p-3 rounded-lg border border-dashed text-center space-y-1.5 ${
                isDark ? 'border-[#292C30] bg-[#17191C]/50' : 'border-[#D1D5DB] bg-[#FFFFFF]'
              }`}
            >
              <BookOpen className="w-4 h-4 mx-auto opacity-40" />
              <div className={`text-[10px] ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                No chapters in {subject.name} yet.
              </div>
              <button
                type="button"
                onClick={onAddChapter}
                style={{ color: accentColor }}
                className="text-[10px] font-bold hover:underline cursor-pointer"
              >
                + Add First Chapter
              </button>
            </div>
          ) : visibleChapters.length === 0 ? (
            <div className={`text-[10px] text-center py-2 ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
              No chapters match the current filter.
            </div>
          ) : (
            visibleChapters.map((chapter, idx) => (
              <ChapterAccordion
                key={chapter.id}
                chapter={chapter}
                isExpanded={expandedChapterIds.has(chapter.id)}
                canMoveUp={idx > 0 && topicFilter === 'all' && !sq}
                canMoveDown={idx < visibleChapters.length - 1 && topicFilter === 'all' && !sq}
                topicFilter={topicFilter}
                searchQuery={searchQuery}
                isDark={isDark}
                accentColor={accentColor}
                contrastText={contrastText}
                onToggleExpand={() => onToggleChapterExpand(chapter.id)}
                onMove={(dir) => onMoveChapter(chapter.id, dir)}
                onEditChapter={() => onEditChapter(chapter)}
                onDeleteChapter={() => onDeleteChapter(chapter)}
                onAddTopic={() => onAddTopic(chapter.id)}
                onEditTopic={(topic) => onEditTopic(chapter.id, topic)}
                onDeleteTopic={(topicId) => onDeleteTopic(chapter.id, topicId)}
                onToggleTopic={(topicId) => onToggleTopic(chapter.id, topicId)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};
