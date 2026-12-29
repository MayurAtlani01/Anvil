import React, { useState } from 'react';
import { Check, Copy, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { Drawer, Facts, RowMenu } from '@/panel/list';
import { Button, Card, IconButton } from '@/panel/ui';
import { Formula } from '@/types';
import { BookmarkButton } from '@/components/BookmarkButton';
import { FormulaText, MathText } from '@/components/MathText';

interface FormulaCardProps {
  formula: Formula;
  chapterTitle?: string;
  recallMode: boolean;
  onEdit?: () => void;
  onDelete?: () => void;
  onReviewed?: () => void;
}

export const FormulaCard: React.FC<FormulaCardProps> = ({
  formula,
  chapterTitle,
  recallMode,
  onEdit,
  onDelete,
  onReviewed,
}) => {
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [recallInput, setRecallInput] = useState('');
  const [markedReviewed, setMarkedReviewed] = useState(false);

  const isHidden = recallMode && !revealed;

  const handleCopy = () => {
    navigator.clipboard.writeText(formula.formula);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleMarkReviewed = () => {
    setMarkedReviewed(true);
    onReviewed?.();
  };

  return (
    <Card>
      <div className="flex items-start gap-1">
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-extrabold tracking-tight leading-snug">{formula.name}</h2>
          <Facts
            items={[
              formula.subject,
              chapterTitle,
              formula.topic,
              formula.difficulty,
              formula.isLibrary && 'ANVIL library',
            ]}
          />
        </div>
        <div className="flex -mr-2 -mt-1.5">
          <BookmarkButton
            contentId={formula.id}
            url={`anvil://exam/formula/${formula.id}`}
            title={formula.name}
            snippet={formula.formula}
            contentType="formula"
            tags={[formula.subject, formula.topic, 'exam', ...(formula.tags || [])]}
          />
          {!formula.isLibrary && onEdit && onDelete && (
            <RowMenu
              label={`Options for ${formula.name}`}
              items={[
                { icon: Pencil, label: 'Edit', onClick: onEdit },
                { icon: Trash2, label: 'Delete', onClick: onDelete, danger: true },
              ]}
            />
          )}
        </div>
      </div>

      {isHidden ? (
        <div className="mt-3 space-y-2">
          <input
            type="text"
            value={recallInput}
            onChange={(e) => setRecallInput(e.target.value)}
            aria-label="Write it from memory"
            placeholder="Write it from memory"
            className="w-full h-11 px-3.5 rounded-xl border border-line bg-raised font-mono text-sm text-ink placeholder:font-sans placeholder:text-faint"
          />
          <Button kind="main" className="w-full" onClick={() => setRevealed(true)}>
            Show Formula
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-center gap-1 rounded-xl bg-raised pl-4 pr-1.5 py-2 min-h-[3.25rem]">
            <code className="flex-1 min-w-0 text-base font-semibold text-accent [overflow-wrap:anywhere]">
              <FormulaText formula={formula.formula} />
            </code>
            {recallMode && (
              <IconButton
                icon={RotateCcw}
                label="Hide again"
                onClick={() => {
                  setRevealed(false);
                  setMarkedReviewed(false);
                }}
              />
            )}
            <IconButton
              icon={copied ? Check : Copy}
              label={copied ? 'Copied' : 'Copy formula'}
              onClick={handleCopy}
            />
          </div>
          {recallMode && (
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-sm text-soft">
                {recallInput.trim() && (
                  <>
                    You wrote <code className="text-ink">{recallInput}</code>
                  </>
                )}
              </span>
              <Button icon={Check} disabled={markedReviewed} onClick={handleMarkReviewed}>
                {markedReviewed ? 'Saved' : 'I Knew It'}
              </Button>
            </div>
          )}
        </>
      )}

      {formula.variables?.length > 0 && (
        <dl className="mt-3 space-y-1 text-sm">
          {formula.variables.map((v, idx) => (
            <div key={idx} className="flex gap-3">
              <dt className="min-w-[2rem] font-mono font-bold text-accent">
                {/[\\_^]/.test(v.symbol) ? <MathText text={`$${v.symbol}$`} /> : v.symbol}
              </dt>
              <dd className="text-soft">
                <MathText text={v.meaning} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      {formula.explanation && (
        <p className="mt-3 text-sm leading-relaxed text-soft">
          <MathText text={formula.explanation} />
        </p>
      )}
      {formula.example && (
        <div className="mt-3">
          <Drawer label="Example">
            <MathText text={formula.example} />
          </Drawer>
        </div>
      )}
      {formula.tags && formula.tags.length > 0 && (
        <p className="mt-3 text-xs text-faint">{formula.tags.map((tag) => `#${tag}`).join(' ')}</p>
      )}
    </Card>
  );
};
