import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/utils/cn';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'full';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 'md',
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxWidthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    full: 'max-w-xl',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70 animate-fade-in">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'relative w-full z-10 bg-card border border-line rounded-2xl shadow-popover overflow-hidden flex flex-col max-h-[92vh] animate-scale-in text-ink',
          maxWidthClasses[maxWidth],
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 px-5 pt-5 pb-2">
          <div>
            <h3 className="text-xl font-black tracking-[-0.03em]">{title}</h3>
            {description && <p className="text-xs text-soft mt-1">{description}</p>}
          </div>
          <button
            onClick={onClose}
            type="button"
            aria-label="Close"
            className="w-9 h-9 -mt-1 -mr-2 grid place-items-center rounded-full text-soft hover:text-ink hover:bg-raised shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-3 overflow-y-auto flex-1">{children}</div>

        {/* Footer */}
        {footer && <div className="flex items-center justify-end gap-2 px-5 pt-2 pb-5">{footer}</div>}
      </div>
    </div>
  );
};
