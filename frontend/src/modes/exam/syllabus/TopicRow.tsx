import React from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import { SyllabusTopic } from '@/types';
import { RowMenu } from '@/panel/list';
import { cn } from '@/utils/cn';

interface TopicRowProps {
  topic: SyllabusTopic;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export const TopicRow: React.FC<TopicRowProps> = ({ topic, onToggle, onEdit, onDelete }) => (
  <li className="flex items-start gap-1">
    <button
      type="button"
      role="checkbox"
      aria-checked={topic.completed}
      onClick={onToggle}
      className="flex-1 min-w-0 flex items-start gap-3 py-2 text-left group"
    >
      <span
        className={cn(
          'mt-px w-5 h-5 rounded-full grid place-items-center border-2 shrink-0 transition',
          topic.completed
            ? 'bg-accent border-accent text-on-accent'
            : 'border-faint group-hover:border-accent',
        )}
      >
        {topic.completed && <Check className="w-3 h-3" strokeWidth={4} />}
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            'block text-sm font-semibold leading-snug [overflow-wrap:anywhere]',
            topic.completed ? 'line-through text-faint' : 'text-ink',
          )}
        >
          {topic.title}
        </span>
        {topic.notes && <span className="block mt-0.5 text-xs text-faint">{topic.notes}</span>}
      </span>
    </button>
    <RowMenu
      label={`Options for ${topic.title}`}
      items={[
        { icon: Pencil, label: 'Edit', onClick: onEdit },
        { icon: Trash2, label: 'Delete', onClick: onDelete, danger: true },
      ]}
    />
  </li>
);
