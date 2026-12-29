import React from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Facts, RowMenu } from '@/panel/list';
import { Button } from '@/panel/ui';
import { SyllabusChapter, SyllabusSubject, SyllabusTopic } from '@/types';
import { calculateSubjectProgress } from './progressUtils';
import { ChapterAccordion } from './ChapterAccordion';

interface SubjectCardProps {
  subject: SyllabusSubject;
  isExpanded: boolean;
  expandedChapterIds: Set<string>;
  topicFilter: 'all' | 'pending' | 'completed';
  searchQuery: string;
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
      subject.name.toLowerCase().includes(sq) || (subject.code && subject.code.toLowerCase().includes(sq));
    if (matchesSubject) return true;
    const matchesChapter = ch.title.toLowerCase().includes(sq);
    const matchesTopic = ch.topics.some(
      (t) => t.title.toLowerCase().includes(sq) || (t.notes && t.notes.toLowerCase().includes(sq)),
    );
    return matchesChapter || matchesTopic;
  });

  return (
    <section className="rounded-xl border border-line bg-card px-4 pt-3 pb-1">
      <div className="flex items-start gap-1 pb-3">
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={onToggleSubjectExpand}
          className="flex-1 min-w-0 pt-1 text-left"
        >
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-base font-extrabold tracking-tight leading-snug [overflow-wrap:anywhere]">
              {subject.name}
            </span>
            <span className="text-base font-black text-accent">{progress.percentage}%</span>
          </span>
          <Facts
            items={[
              subject.code,
              `${subject.chapters.length} ${subject.chapters.length === 1 ? 'chapter' : 'chapters'}`,
              subject.description,
            ]}
          />
        </button>
        <RowMenu
          label={`Options for ${subject.name}`}
          className="-mr-2"
          items={[
            { icon: Plus, label: 'Add chapter', onClick: onAddChapter },
            { icon: Pencil, label: 'Edit', onClick: onEditSubject },
            { icon: Trash2, label: 'Delete', onClick: onDeleteSubject, danger: true },
          ]}
        />
      </div>

      {isExpanded && (
        <>
          {visibleChapters.map((chapter, idx) => (
            <ChapterAccordion
              key={chapter.id}
              chapter={chapter}
              isExpanded={expandedChapterIds.has(chapter.id)}
              canMoveUp={idx > 0 && topicFilter === 'all' && !sq}
              canMoveDown={idx < visibleChapters.length - 1 && topicFilter === 'all' && !sq}
              topicFilter={topicFilter}
              searchQuery={searchQuery}
              onToggleExpand={() => onToggleChapterExpand(chapter.id)}
              onMove={(dir) => onMoveChapter(chapter.id, dir)}
              onEditChapter={() => onEditChapter(chapter)}
              onDeleteChapter={() => onDeleteChapter(chapter)}
              onAddTopic={() => onAddTopic(chapter.id)}
              onEditTopic={(topic) => onEditTopic(chapter.id, topic)}
              onDeleteTopic={(topicId) => onDeleteTopic(chapter.id, topicId)}
              onToggleTopic={(topicId) => onToggleTopic(chapter.id, topicId)}
            />
          ))}
          {subject.chapters.length === 0 ? (
            <div className="pb-3">
              <Button kind="main" icon={Plus} onClick={onAddChapter}>
                Add Chapter
              </Button>
            </div>
          ) : (
            visibleChapters.length === 0 && (
              <p className="py-3 border-t border-line text-sm text-soft">
                {topicFilter === 'pending' ? 'All done here.' : 'Nothing done here yet.'}
              </p>
            )
          )}
        </>
      )}
    </section>
  );
};
