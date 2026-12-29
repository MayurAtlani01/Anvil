import React from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { RowMenu } from '@/panel/list';
import { cn } from '@/utils/cn';
import { SyllabusChapter, SyllabusTopic } from '@/types';
import { calculateChapterProgress } from './progressUtils';
import { TopicRow } from './TopicRow';

interface ChapterAccordionProps {
  chapter: SyllabusChapter;
  isExpanded: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  topicFilter: 'all' | 'pending' | 'completed';
  searchQuery: string;
  onToggleExpand: () => void;
  onMove: (direction: 'up' | 'down') => void;
  onEditChapter: () => void;
  onDeleteChapter: () => void;
  onAddTopic: () => void;
  onEditTopic: (topic: SyllabusTopic) => void;
  onDeleteTopic: (topicId: string) => void;
  onToggleTopic: (topicId: string) => void;
}

export const ChapterAccordion: React.FC<ChapterAccordionProps> = ({
  chapter,
  isExpanded,
  canMoveUp,
  canMoveDown,
  topicFilter,
  searchQuery,
  onToggleExpand,
  onMove,
  onEditChapter,
  onDeleteChapter,
  onAddTopic,
  onEditTopic,
  onDeleteTopic,
  onToggleTopic,
}) => {
  const progress = calculateChapterProgress(chapter);
  const sq = searchQuery.trim().toLowerCase();

  const visibleTopics = chapter.topics.filter((topic) => {
    if (topicFilter === 'pending' && topic.completed) return false;
    if (topicFilter === 'completed' && !topic.completed) return false;
    if (sq) {
      return (
        topic.title.toLowerCase().includes(sq) ||
        (topic.notes && topic.notes.toLowerCase().includes(sq)) ||
        chapter.title.toLowerCase().includes(sq)
      );
    }
    return true;
  });

  return (
    <div className="border-t border-line">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={onToggleExpand}
          className="flex-1 min-w-0 flex items-center gap-2 py-3 text-left"
        >
          <ChevronDown
            className={cn('w-4 h-4 shrink-0 text-soft transition-transform', !isExpanded && '-rotate-90')}
          />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold leading-snug [overflow-wrap:anywhere]">
              {chapter.title}
            </span>
            {chapter.description && <span className="block text-xs text-faint">{chapter.description}</span>}
          </span>
          <span
            className={cn('text-xs font-bold', progress.percentage === 100 ? 'text-accent' : 'text-faint')}
          >
            {progress.completed}/{progress.total}
          </span>
        </button>
        <RowMenu
          label={`Options for ${chapter.title}`}
          items={[
            { icon: Plus, label: 'Add topic', onClick: onAddTopic },
            { icon: Pencil, label: 'Edit', onClick: onEditChapter },
            canMoveUp && { icon: ArrowUp, label: 'Move up', onClick: () => onMove('up') },
            canMoveDown && { icon: ArrowDown, label: 'Move down', onClick: () => onMove('down') },
            { icon: Trash2, label: 'Delete', onClick: onDeleteChapter, danger: true },
          ]}
        />
      </div>

      {isExpanded && (
        <ul className="pl-6 pb-2">
          {visibleTopics.map((topic) => (
            <TopicRow
              key={topic.id}
              topic={topic}
              onToggle={() => onToggleTopic(topic.id)}
              onEdit={() => onEditTopic(topic)}
              onDelete={() => onDeleteTopic(topic.id)}
            />
          ))}
          {chapter.topics.length === 0 && (
            <li>
              <button type="button" onClick={onAddTopic} className="py-2 text-sm font-bold text-accent">
                Add a topic
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
};
