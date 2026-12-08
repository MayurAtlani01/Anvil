import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';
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
  isDark: boolean;
  accentColor: string;
  contrastText: string;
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
  isDark,
  accentColor,
  contrastText,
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
    <div
      className={`rounded-xl border overflow-hidden ${
        isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
      }`}
    >
      {/* Chapter Header */}
      <div className="px-2.5 py-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
        >
          {isExpanded ? (
            <ChevronDown className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`} />
          ) : (
            <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`} />
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[11px] font-bold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                {chapter.title}
              </span>
              <span
                className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-full"
                style={{
                  backgroundColor: `${accentColor}16`,
                  color: accentColor,
                }}
              >
                {progress.completed}/{progress.total} • {progress.percentage}%
              </span>
            </div>
            {chapter.description && (
              <p className={`text-[10px] truncate mt-0.5 ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                {chapter.description}
              </p>
            )}
          </div>
        </button>

        {/* Chapter Controls */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!canMoveUp}
            onClick={() => onMove('up')}
            title="Move chapter up"
            className={`p-1 rounded transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
              isDark
                ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#111315]'
                : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
            }`}
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={!canMoveDown}
            onClick={() => onMove('down')}
            title="Move chapter down"
            className={`p-1 rounded transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
              isDark
                ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#111315]'
                : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
            }`}
          >
            <ArrowDown className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onAddTopic}
            title="Add topic"
            style={{ color: accentColor }}
            className={`p-1 rounded transition-colors cursor-pointer ${
              isDark ? 'hover:bg-[#111315]' : 'hover:bg-[#F3F4F6]'
            }`}
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onEditChapter}
            title="Edit chapter"
            className={`p-1 rounded transition-colors cursor-pointer ${
              isDark
                ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#111315]'
                : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
            }`}
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onDeleteChapter}
            title="Delete chapter"
            className="p-1 rounded text-[#73767C] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Chapter Progress Bar */}
      <div className="px-2.5 pb-2">
        <div
          className="anvil-exam-progress-track"
          style={{
            height: 4,
            backgroundColor: isDark ? '#111315' : '#E5E7EB',
          }}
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

      {/* Topics List */}
      {isExpanded && (
        <div
          className={`px-2.5 pb-2.5 pt-1.5 border-t space-y-1.5 ${
            isDark ? 'border-[#202327] bg-[#131518]' : 'border-[#F3F4F6] bg-[#F9FAFB]'
          }`}
        >
          {visibleTopics.length === 0 ? (
            <div className="flex items-center justify-between py-1.5 px-1">
              <span className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                {chapter.topics.length === 0
                  ? 'No topics added yet.'
                  : 'No topics match the current filter.'}
              </span>
              {chapter.topics.length === 0 && (
                <button
                  type="button"
                  onClick={onAddTopic}
                  style={{ color: accentColor }}
                  className="text-[10px] font-semibold hover:underline cursor-pointer"
                >
                  + Add Topic
                </button>
              )}
            </div>
          ) : (
            visibleTopics.map((topic) => (
              <TopicRow
                key={topic.id}
                topic={topic}
                isDark={isDark}
                accentColor={accentColor}
                contrastText={contrastText}
                onToggle={() => onToggleTopic(topic.id)}
                onEdit={() => onEditTopic(topic)}
                onDelete={() => onDeleteTopic(topic.id)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};
