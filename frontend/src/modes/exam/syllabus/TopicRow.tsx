import React from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import { SyllabusTopic } from '@/types';

interface TopicRowProps {
  topic: SyllabusTopic;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export const TopicRow: React.FC<TopicRowProps> = ({
  topic,
  isDark,
  accentColor,
  contrastText,
  onToggle,
  onEdit,
  onDelete,
}) => {
  return (
    <div
      className={`anvil-exam-topic-row group flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg border ${
        topic.completed
          ? isDark
            ? 'bg-[#0D0F10]/60 border-[#202327]'
            : 'bg-[#F9FAFB]/80 border-[#E5E7EB]'
          : isDark
          ? 'bg-[#0D0F10] border-[#24272B] hover:border-[#34383E]'
          : 'bg-[#FFFFFF] border-[#E5E7EB] hover:border-[#D1D5DB]'
      }`}
    >
      <label className="flex items-start gap-2 min-w-0 flex-1 cursor-pointer select-none">
        <button
          type="button"
          role="checkbox"
          aria-checked={topic.completed}
          aria-label={`Mark ${topic.title} as ${topic.completed ? 'incomplete' : 'complete'}`}
          onClick={onToggle}
          style={
            topic.completed
              ? { backgroundColor: accentColor, borderColor: accentColor, color: contrastText }
              : undefined
          }
          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
            topic.completed
              ? ''
              : isDark
              ? 'bg-[#17191C] border-[#383C42] hover:border-[#525860]'
              : 'bg-[#FFFFFF] border-[#D1D5DB] hover:border-[#9CA3AF]'
          }`}
        >
          {topic.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
        </button>

        <div className="min-w-0 flex-1">
          <span
            className={`text-[11px] font-medium leading-snug block break-words ${
              topic.completed
                ? isDark
                  ? 'line-through text-[#73767C]'
                  : 'line-through text-[#9CA3AF]'
                : isDark
                ? 'text-[#E5E7EB]'
                : 'text-[#111827]'
            }`}
          >
            {topic.title}
          </span>
          {topic.notes && (
            <span
              className={`text-[10px] block mt-0.5 leading-snug ${
                isDark ? 'text-[#73767C]' : 'text-[#6B7280]'
              }`}
            >
              {topic.notes}
            </span>
          )}
        </div>
      </label>

      <div className="flex items-center gap-0.5 shrink-0 opacity-80 group-hover:opacity-100">
        <button
          type="button"
          onClick={onEdit}
          title="Edit topic"
          className={`p-1 rounded transition-colors cursor-pointer ${
            isDark
              ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#17191C]'
              : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
          }`}
        >
          <Pencil className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          title="Delete topic"
          className="p-1 rounded text-[#73767C] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
