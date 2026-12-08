import React, { useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Formula } from '@/types';
import { BookmarkButton } from '@/components/BookmarkButton';

interface FormulaCardProps {
  formula: Formula;
  chapterTitle?: string;
  recallMode: boolean;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onEdit?: () => void;
  onDelete?: () => void;
  onReviewed?: () => void;
}

export const FormulaCard: React.FC<FormulaCardProps> = ({
  formula,
  chapterTitle,
  recallMode,
  isDark,
  accentColor,
  contrastText,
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

  const difficultyClass =
    formula.difficulty === 'easy'
      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
      : formula.difficulty === 'hard'
      ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
      : 'bg-amber-500/10 text-amber-400 border-amber-500/25';

  return (
    <div
      className={`p-3 rounded-xl border transition-colors space-y-2.5 ${
        isDark
          ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
          : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
      }`}
    >
      {/* Header: Title, Badges, Actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h4 className={`text-xs font-bold leading-snug ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
              {formula.name}
            </h4>
            {formula.isLibrary ? (
              <span
                className={`text-[9px] px-1.5 py-0.2 rounded font-semibold border ${
                  isDark
                    ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                    : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
                }`}
              >
                Curated
              </span>
            ) : (
              <span
                className="text-[9px] px-1.5 py-0.2 rounded font-semibold border"
                style={{
                  backgroundColor: `${accentColor}16`,
                  borderColor: `${accentColor}30`,
                  color: accentColor,
                }}
              >
                Personal
              </span>
            )}
            {formula.difficulty && (
              <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase border ${difficultyClass}`}>
                {formula.difficulty}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <span
              className={`text-[10px] font-medium ${
                isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'
              }`}
            >
              {formula.subject}
              {chapterTitle ? ` › ${chapterTitle}` : ''}
              {formula.topic ? ` • ${formula.topic}` : ''}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <BookmarkButton
            contentId={formula.id}
            url={`anvil://exam/formula/${formula.id}`}
            title={formula.name}
            snippet={formula.formula}
            contentType="formula"
            tags={[formula.subject, formula.topic, 'exam', ...(formula.tags || [])]}
          />
          {!formula.isLibrary && onEdit && (
            <button
              type="button"
              onClick={onEdit}
              title="Edit formula"
              className={`p-1 rounded transition-colors cursor-pointer ${
                isDark
                  ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#17191C]'
                  : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          {!formula.isLibrary && onDelete && (
            <button
              type="button"
              onClick={onDelete}
              title="Delete formula"
              className="p-1 rounded text-[#73767C] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expression Box / Recall Mode */}
      {isHidden ? (
        <div
          className={`p-2.5 rounded-lg border space-y-2 ${
            isDark ? 'bg-[#0D0F10] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
              Recall Mode — type or recall the formula from memory
            </span>
            <EyeOff className="w-3.5 h-3.5 text-[#73767C] shrink-0" />
          </div>
          <input
            type="text"
            value={recallInput}
            onChange={(e) => setRecallInput(e.target.value)}
            placeholder="Type your recalled expression (optional)..."
            className={`w-full px-2 py-1.5 rounded font-mono text-[11px] border focus:outline-none ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                : 'bg-[#F9FAFB] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
            }`}
          />
          <button
            type="button"
            onClick={() => setRevealed(true)}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="w-full py-1.5 rounded-md text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Reveal Formula</span>
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div
            className={`p-2.5 rounded-lg font-mono text-xs border flex items-center justify-between gap-2 ${
              isDark ? 'bg-[#0D0F10] border-[#202327]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
            }`}
            style={{ color: accentColor }}
          >
            <code className="break-all font-semibold">{formula.formula}</code>
            <div className="flex items-center gap-1 shrink-0">
              {recallMode && (
                <button
                  type="button"
                  onClick={() => {
                    setRevealed(false);
                    setMarkedReviewed(false);
                  }}
                  title="Hide again"
                  className={`p-1 rounded cursor-pointer ${
                    isDark ? 'text-[#73767C] hover:text-[#F5F5F4]' : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={handleCopy}
                title="Copy formula"
                className="p-1 cursor-pointer hover:opacity-80"
                style={{ color: accentColor }}
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {recallMode && revealed && (
            <div className="flex items-center justify-between gap-2 px-1">
              {recallInput.trim() ? (
                <span className={`text-[10px] font-mono truncate ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                  Your attempt: {recallInput}
                </span>
              ) : (
                <span className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                  Compare with your recall
                </span>
              )}
              <button
                type="button"
                onClick={handleMarkReviewed}
                disabled={markedReviewed}
                className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                  markedReviewed
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : isDark
                    ? 'bg-[#17191C] border border-[#292C30] text-[#F5F5F4] hover:border-[#383C42]'
                    : 'bg-[#FFFFFF] border border-[#D1D5DB] text-[#111827] hover:bg-[#F3F4F6]'
                }`}
              >
                <Check className="w-3 h-3" />
                <span>{markedReviewed ? 'Reviewed' : 'Mark Recalled'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Variables Breakdown */}
      {formula.variables && formula.variables.length > 0 && (
        <div
          className={`p-2 rounded-lg border space-y-1 ${
            isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
          }`}
        >
          <div className={`text-[9px] font-bold uppercase tracking-wider ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
            Variables & Symbols
          </div>
          <div className="space-y-1">
            {formula.variables.map((v, idx) => (
              <div key={idx} className="flex items-baseline gap-2 text-[10px]">
                <code
                  className="font-mono font-bold px-1 py-0.2 rounded shrink-0"
                  style={{
                    backgroundColor: `${accentColor}16`,
                    color: accentColor,
                  }}
                >
                  {v.symbol}
                </code>
                <span className={isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}>{v.meaning}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Conceptual Explanation */}
      <p className={`text-[11px] leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
        {formula.explanation}
      </p>

      {/* Worked Example */}
      {formula.example && (
        <div
          className={`p-2 rounded-lg border text-[10px] leading-relaxed ${
            isDark
              ? 'bg-[#17191C]/70 border-[#24272B] text-[#D1D5DB]'
              : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#374151]'
          }`}
        >
          <span className="font-bold" style={{ color: accentColor }}>
            Example:{' '}
          </span>
          {formula.example}
        </div>
      )}

      {/* Tags */}
      {formula.tags && formula.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {formula.tags.map((tag, idx) => (
            <span
              key={idx}
              className={`text-[9px] px-1.5 py-0.2 rounded border ${
                isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#73767C]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              #{tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
