import React from 'react';
import { Button } from '@/panel/ui';
import { cn } from '@/utils/cn';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
  className,
}) => {
  return (
    <div className={cn('flex flex-col items-center justify-center py-10 text-center', className)}>
      <h4 className="text-lg font-extrabold tracking-tight text-ink">{title}</h4>
      <p className="mt-1 text-sm text-soft max-w-[17rem]">{description}</p>
      {actionLabel && onAction && (
        <Button kind="main" className="mt-5" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
};
