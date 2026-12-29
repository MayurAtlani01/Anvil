import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LucideIcon, MoreHorizontal, Plus, SlidersHorizontal } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { cn } from '@/utils/cn';
import { Button, IconButton } from './ui';

/** What pages with a list of saved things share: toolbar, row menu, answer drawer, delete question. */

interface MenuItem {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  danger?: boolean;
}

export const RowMenu: React.FC<{
  label: string;
  items: Array<MenuItem | false | undefined>;
  className?: string;
}> = ({ label, items, className }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handlePress = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setIsOpen(false);
      ref.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', handlePress);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePress);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  return (
    <div ref={ref} className={cn('relative shrink-0', className)}>
      <IconButton
        icon={MoreHorizontal}
        label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      />
      {isOpen && (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 min-w-[10rem] p-1.5 rounded-xl border border-line bg-raised shadow-popover"
        >
          {items.map(
            (item) =>
              item && (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    item.onClick();
                  }}
                  className={cn(
                    'w-full h-10 px-3 rounded-lg flex items-center gap-2.5 text-sm font-semibold whitespace-nowrap hover:bg-card',
                    item.danger && 'text-rose-500',
                  )}
                >
                  <item.icon className="w-4 h-4" />
                  {item.label}
                </button>
              ),
          )}
        </div>
      )}
    </div>
  );
};

/** Main buttons in one row; the filters stay folded away until asked for. */
export const ListToolbar: React.FC<{
  addLabel?: string;
  onAdd?: () => void;
  children?: React.ReactNode;
  filters?: React.ReactNode;
  filtersOn?: boolean;
}> = ({ addLabel = 'Add', onAdd, children, filters, filtersOn }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="mb-3">
      <div className="flex items-center gap-2">
        {children}
        <span className="flex-1" />
        {filters && (
          <IconButton
            icon={SlidersHorizontal}
            label="Filter"
            aria-expanded={isOpen}
            className={filtersOn ? '!text-accent' : undefined}
            onClick={() => setIsOpen(!isOpen)}
          />
        )}
        {onAdd && (
          <Button kind="main" icon={Plus} className="h-9" onClick={onAdd}>
            {addLabel}
          </Button>
        )}
      </div>
      {filters && isOpen && <div className="mt-3 grid grid-cols-2 gap-2">{filters}</div>}
    </div>
  );
};

export const Drawer: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <details className="group">
    <summary className="flex items-center gap-1.5 cursor-pointer list-none text-sm font-bold text-soft hover:text-ink">
      {label}
      <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
    </summary>
    <div className="mt-2 text-sm leading-relaxed text-ink whitespace-pre-wrap [overflow-wrap:anywhere]">
      {children}
    </div>
  </details>
);

/** One quiet line of facts, such as "Operating Systems · Deadlocks · medium". */
export const Facts: React.FC<{ items: Array<string | number | false | null | undefined> }> = ({ items }) => (
  <p className="text-xs font-semibold leading-relaxed text-faint">{items.filter(Boolean).join(' · ')}</p>
);

export const DeleteDialog: React.FC<{
  name?: string;
  onClose: () => void;
  onDelete: () => Promise<void>;
  title: string;
}> = ({ name, onClose, onDelete, title }) => {
  const [isDeleting, setIsDeleting] = useState(false);
  return (
    <Modal
      isOpen={name !== undefined}
      onClose={onClose}
      title={title}
      maxWidth="sm"
      footer={
        <>
          <Button onClick={onClose}>Keep</Button>
          <Button
            className="bg-rose-600 border-rose-600 text-white hover:border-rose-600 hover:brightness-110"
            disabled={isDeleting}
            onClick={async () => {
              setIsDeleting(true);
              try {
                await onDelete();
              } finally {
                setIsDeleting(false);
              }
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed line-clamp-4">{name}</p>
      <p className="mt-1 text-sm text-soft">This cannot be undone.</p>
    </Modal>
  );
};
