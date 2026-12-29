import React from 'react';
import { X } from 'lucide-react';
import { useToastStore, ToastMessage } from '@/store/useToastStore';
import { cn } from '@/utils/cn';

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 inset-x-4 z-[60] flex flex-col items-center gap-2 pointer-events-none">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={() => removeToast(toast.id)} />
      ))}
    </div>
  );
};

const ToastItem: React.FC<{ toast: ToastMessage; onDismiss: () => void }> = ({ toast, onDismiss }) => (
  <div
    role={toast.type === 'error' ? 'alert' : 'status'}
    className="pointer-events-auto flex items-center gap-2.5 max-w-full pl-4 pr-1.5 py-1.5 rounded-2xl bg-ink text-canvas shadow-elevated text-sm font-bold animate-slide-down"
  >
    <span
      className={cn('w-2 h-2 rounded-full shrink-0', toast.type === 'error' ? 'bg-rose-500' : 'bg-accent')}
      aria-hidden="true"
    />
    <span className="min-w-0 py-1.5 [overflow-wrap:anywhere]">
      {toast.title && <span className="block">{toast.title}</span>}
      {toast.message}
    </span>
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Close message"
      className="w-8 h-8 grid place-items-center rounded-full shrink-0 opacity-60 hover:opacity-100"
    >
      <X className="w-4 h-4" />
    </button>
  </div>
);
