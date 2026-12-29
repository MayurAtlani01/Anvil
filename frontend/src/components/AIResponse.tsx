import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Facts } from '@/panel/list';
import { Button, Card, IconButton } from '@/panel/ui';
import { LoadingState } from './LoadingState';
import { useToastStore } from '@/store/useToastStore';

interface AIResponseProps {
  title?: string;
  summaryText?: string;
  bulletPoints?: string[];
  simplified?: string;
  practicalExample?: string;
  relatedConcepts?: string[];
  isLoading?: boolean;
  onAction?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
}

export const AIResponse: React.FC<AIResponseProps> = ({
  title,
  summaryText,
  bulletPoints,
  simplified,
  practicalExample,
  relatedConcepts,
  isLoading,
  onAction,
  className,
}) => {
  const [isCopied, setIsCopied] = useState(false);
  const { addToast } = useToastStore();

  if (isLoading) {
    return <LoadingState type="ai" className={className} />;
  }

  const handleCopy = () => {
    const fullText = [
      title,
      summaryText,
      bulletPoints ? bulletPoints.map((b) => `• ${b}`).join('\n') : '',
      simplified ? `Simplified: ${simplified}` : '',
      practicalExample ? `Example: ${practicalExample}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    navigator.clipboard.writeText(fullText);
    setIsCopied(true);
    addToast({ type: 'success', message: 'Copied' });
    setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <Card className={className}>
      <div className="flex items-start gap-1">
        <h2 className="flex-1 min-w-0 text-base font-extrabold tracking-tight leading-snug line-clamp-3">
          {title}
        </h2>
        <IconButton
          icon={isCopied ? Check : Copy}
          label={isCopied ? 'Copied' : 'Copy'}
          className="-mr-2 -mt-1.5"
          onClick={handleCopy}
        />
      </div>
      <div className="mt-2 space-y-3 text-sm leading-relaxed">
        {summaryText && <p>{summaryText}</p>}
        {bulletPoints && bulletPoints.length > 0 && (
          <ul className="pl-4 list-disc marker:text-accent space-y-1">
            {bulletPoints.map((point, i) => (
              <li key={i}>{point}</li>
            ))}
          </ul>
        )}
        {simplified && (
          <div>
            <h3 className="font-extrabold">In simple words</h3>
            <p className="text-soft">{simplified}</p>
          </div>
        )}
        {practicalExample && (
          <div>
            <h3 className="font-extrabold">Example</h3>
            <p className="text-soft whitespace-pre-wrap">{practicalExample}</p>
          </div>
        )}
        {relatedConcepts && relatedConcepts.length > 0 && <Facts items={['See also', ...relatedConcepts]} />}
        {onAction && <Button onClick={onAction.onClick}>{onAction.label}</Button>}
      </div>
    </Card>
  );
};
