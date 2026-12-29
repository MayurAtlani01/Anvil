import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, Calculator, EyeOff, Plus, Trash2 } from 'lucide-react';
import { useExamStore } from '@/store/useExamStore';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { useToastStore } from '@/store/useToastStore';
import { Modal } from '@/components/Modal';
import { Formula } from '@/types';
import { FormulaCard } from './FormulaCard';
import { FormulaEditorModal } from './FormulaEditorModal';

interface FormulaSheetProps {
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  onConsumePrefill?: () => void;
  onFallbackToNote?: (capture: { text: string; url?: string; title?: string }) => void;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
}

export const FormulaSheet: React.FC<FormulaSheetProps> = ({
  prefillCapture,
  onConsumePrefill,
  onFallbackToNote,
  isDark,
  accentColor,
  contrastText,
}) => {
  const {
    allFormulas,
    syllabusSubjects,
    searchQuery,
    addFormula,
    updateFormula,
    deleteFormula,
    reviewFormula,
  } = useExamStore();

  const { isBookmarked } = useBookmarksStore();
  const { addToast } = useToastStore();

  const [sourceFilter, setSourceFilter] = useState<'all' | 'personal' | 'library'>('all');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('all');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('all');
  const [bookmarkedOnly, setBookmarkedOnly] = useState<boolean>(false);
  const [recallMode, setRecallMode] = useState<boolean>(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingFormula, setEditingFormula] = useState<Formula | null>(null);
  const [selectionPrefill, setSelectionPrefill] = useState<{
    text: string;
    url?: string;
    title?: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Formula | null>(null);

  useEffect(() => {
    if (prefillCapture && prefillCapture.text.trim()) {
      setEditingFormula(null);
      setSelectionPrefill(prefillCapture);
      setEditorOpen(true);
      onConsumePrefill?.();
    }
  }, [prefillCapture, onConsumePrefill]);

  // Build subject options from Syllabus + existing formulas
  const subjectOptions = useMemo(() => {
    const map = new Map<string, { label: string; syllabusId?: string }>();
    for (const sub of syllabusSubjects) {
      map.set(sub.name.toLowerCase().trim(), { label: sub.name, syllabusId: sub.id });
    }
    for (const f of allFormulas) {
      const key = f.subject.toLowerCase().trim();
      if (key && !map.has(key)) {
        map.set(key, { label: f.subject });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [syllabusSubjects, allFormulas]);

  const activeSyllabusSubject = useMemo(() => {
    if (selectedSubjectFilter === 'all') return null;
    return (
      syllabusSubjects.find(
        (s) =>
          s.id === selectedSubjectFilter ||
          s.name.toLowerCase().trim() === selectedSubjectFilter.toLowerCase().trim()
      ) || null
    );
  }, [syllabusSubjects, selectedSubjectFilter]);

  const chapterTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const sub of syllabusSubjects) {
      for (const ch of sub.chapters) {
        map.set(ch.id, ch.title);
      }
    }
    return map;
  }, [syllabusSubjects]);

  const filteredFormulas = useMemo(() => {
    const sq = searchQuery.toLowerCase().trim();
    return allFormulas.filter((f) => {
      if (sourceFilter === 'personal' && f.isLibrary) return false;
      if (sourceFilter === 'library' && !f.isLibrary) return false;

      if (selectedSubjectFilter !== 'all') {
        const matchesSubName =
          f.subject.toLowerCase().trim() === selectedSubjectFilter.toLowerCase().trim();
        const matchesSubId =
          activeSyllabusSubject && f.subjectId === activeSyllabusSubject.id;
        if (!matchesSubName && !matchesSubId) return false;
      }

      if (selectedChapterId !== 'all' && f.chapterId !== selectedChapterId) {
        return false;
      }

      if (bookmarkedOnly && !isBookmarked(f.id) && !isBookmarked(`anvil://exam/formula/${f.id}`)) {
        return false;
      }

      if (sq) {
        return (
          f.name.toLowerCase().includes(sq) ||
          f.formula.toLowerCase().includes(sq) ||
          f.explanation.toLowerCase().includes(sq) ||
          f.subject.toLowerCase().includes(sq) ||
          f.topic.toLowerCase().includes(sq) ||
          (f.tags || []).some((t) => t.toLowerCase().includes(sq)) ||
          (f.variables || []).some(
            (v) => v.symbol.toLowerCase().includes(sq) || v.meaning.toLowerCase().includes(sq)
          )
        );
      }

      return true;
    });
  }, [
    allFormulas,
    sourceFilter,
    selectedSubjectFilter,
    activeSyllabusSubject,
    selectedChapterId,
    bookmarkedOnly,
    isBookmarked,
    searchQuery,
  ]);

  const personalCount = allFormulas.filter((f) => !f.isLibrary).length;
  const libraryCount = allFormulas.filter((f) => f.isLibrary).length;

  const selectClass = `px-2 py-1 rounded-lg text-[10px] font-semibold border focus:outline-none ${
    isDark
      ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4]'
      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
  }`;

  return (
    <div className="space-y-3">
      {/* Top Action & Mode Bar */}
      <div
        className={`p-3 rounded-xl border space-y-2.5 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setRecallMode(!recallMode)}
              style={
                recallMode
                  ? {
                      backgroundColor: `${accentColor}18`,
                      borderColor: `${accentColor}40`,
                      color: accentColor,
                    }
                  : undefined
              }
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                recallMode
                  ? ''
                  : isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD] hover:text-[#F5F5F4]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
              }`}
              title="Hide formulas to practice recalling from memory"
            >
              <EyeOff className="w-3 h-3" />
              <span>{recallMode ? 'Recall Mode: ON' : 'Recall Mode'}</span>
            </button>

            <button
              type="button"
              onClick={() => setBookmarkedOnly(!bookmarkedOnly)}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                bookmarkedOnly
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                  : isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD] hover:text-[#F5F5F4]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              <Bookmark className={`w-3 h-3 ${bookmarkedOnly ? 'fill-current' : ''}`} />
              <span>Bookmarked</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingFormula(null);
              setEditorOpen(true);
            }}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Add Formula</span>
          </button>
        </div>

        {/* Source Separation Pills: All / Personal / Curated Library */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: `All (${allFormulas.length})` },
                { id: 'personal', label: `Personal (${personalCount})` },
                { id: 'library', label: `Curated (${libraryCount})` },
              ] as const
            ).map((opt) => {
              const active = sourceFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceFilter(opt.id)}
                  style={
                    active
                      ? {
                          backgroundColor: `${accentColor}18`,
                          borderColor: `${accentColor}40`,
                          color: accentColor,
                        }
                      : undefined
                  }
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                    active
                      ? ''
                      : isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Subject & Chapter Dropdown Filters */}
        {(subjectOptions.length > 0 || (activeSyllabusSubject && activeSyllabusSubject.chapters.length > 0)) && (
          <div className="grid grid-cols-2 gap-2">
            <select
              value={selectedSubjectFilter}
              onChange={(e) => {
                setSelectedSubjectFilter(e.target.value);
                setSelectedChapterId('all');
              }}
              className={selectClass}
              aria-label="Filter formulas by subject"
            >
              <option value="all">All Subjects</option>
              {subjectOptions.map((opt) => (
                <option key={opt.label} value={opt.label}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={selectedChapterId}
              disabled={!activeSyllabusSubject || activeSyllabusSubject.chapters.length === 0}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              className={`${selectClass} disabled:opacity-50`}
              aria-label="Filter formulas by chapter"
            >
              <option value="all">All Chapters</option>
              {activeSyllabusSubject?.chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Formula List or Empty State */}
      {filteredFormulas.length === 0 ? (
        <div
          className={`p-5 rounded-2xl border text-center space-y-2.5 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div
            className="w-10 h-10 rounded-xl mx-auto flex items-center justify-center border"
            style={{
              backgroundColor: `${accentColor}18`,
              borderColor: `${accentColor}35`,
              color: accentColor,
            }}
          >
            <Calculator className="w-5 h-5" />
          </div>
          <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {allFormulas.length === 0 ? 'No Formulas Saved Yet' : 'No Matching Formulas'}
          </div>
          <p className={`text-[11px] max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            {allFormulas.length === 0
              ? 'Add formulas with expressions, variable explanations, and worked examples for quick revision.'
              : 'Try adjusting your subject, chapter, bookmark, or search filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredFormulas.map((formula) => (
            <FormulaCard
              key={formula.id}
              formula={formula}
              chapterTitle={formula.chapterId ? chapterTitleMap.get(formula.chapterId) : undefined}
              recallMode={recallMode}
              isDark={isDark}
              accentColor={accentColor}
              contrastText={contrastText}
              onEdit={
                formula.isLibrary
                  ? undefined
                  : () => {
                      setEditingFormula(formula);
                      setEditorOpen(true);
                    }
              }
              onDelete={
                formula.isLibrary
                  ? undefined
                  : () => setDeleteTarget(formula)
              }
              onReviewed={() => {
                reviewFormula(formula);
                addToast({ type: 'success', message: `Marked "${formula.name}" as recalled!` });
              }}
            />
          ))}
        </div>
      )}

      {/* Formula Create/Edit Modal */}
      <FormulaEditorModal
        isOpen={editorOpen}
        initialFormula={editingFormula}
        prefillCapture={selectionPrefill}
        syllabusSubjects={syllabusSubjects}
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
        onClose={() => {
          setEditorOpen(false);
          setEditingFormula(null);
          setSelectionPrefill(null);
        }}
        onSubmit={async (formula) => {
          if (editingFormula) {
            await updateFormula(editingFormula.id, formula);
            addToast({ type: 'success', message: `Updated formula "${formula.name}"` });
          } else {
            await addFormula(formula);
            addToast({ type: 'success', message: `Saved formula "${formula.name}"` });
          }
        }}
        onSaveMultiple={async (formulasBatch) => {
          for (const f of formulasBatch) {
            await addFormula(f);
          }
          addToast({
            type: 'success',
            message: `Saved ${formulasBatch.length} formulas to your Formula Sheet`,
          });
        }}
        onSaveAsNoteFallback={onFallbackToNote}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Formula?"
        description="This will remove the personal formula from your sheet."
        maxWidth="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
                isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!deleteTarget) return;
                await deleteFormula(deleteTarget.id);
                addToast({ type: 'info', message: `Deleted "${deleteTarget.name}"` });
                setDeleteTarget(null);
              }}
              className="px-3.5 py-1.5 text-xs font-bold rounded bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </>
        }
      >
        <p className={`text-xs ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
          Are you sure you want to delete <strong>{deleteTarget?.name}</strong>?
        </p>
      </Modal>
    </div>
  );
};
