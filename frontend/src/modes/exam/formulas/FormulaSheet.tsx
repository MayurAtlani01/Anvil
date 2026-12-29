import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, EyeOff } from 'lucide-react';
import { DeleteDialog, ListToolbar } from '@/panel/list';
import { Chips, Empty, IconButton, SelectField } from '@/panel/ui';
import { useExamStore } from '@/store/useExamStore';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { useToastStore } from '@/store/useToastStore';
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
}

export const FormulaSheet: React.FC<FormulaSheetProps> = ({
  prefillCapture,
  onConsumePrefill,
  onFallbackToNote,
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
          s.name.toLowerCase().trim() === selectedSubjectFilter.toLowerCase().trim(),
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
        const matchesSubName = f.subject.toLowerCase().trim() === selectedSubjectFilter.toLowerCase().trim();
        const matchesSubId = activeSyllabusSubject && f.subjectId === activeSyllabusSubject.id;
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
            (v) => v.symbol.toLowerCase().includes(sq) || v.meaning.toLowerCase().includes(sq),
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

  return (
    <div>
      <ListToolbar
        onAdd={() => {
          setEditingFormula(null);
          setEditorOpen(true);
        }}
        filtersOn={selectedSubjectFilter !== 'all'}
        filters={
          subjectOptions.length > 0 && (
            <>
              <SelectField
                label="Subject"
                value={selectedSubjectFilter}
                onChange={(e) => {
                  setSelectedSubjectFilter(e.target.value);
                  setSelectedChapterId('all');
                }}
              >
                <option value="all">All</option>
                {subjectOptions.map((opt) => (
                  <option key={opt.label} value={opt.label}>
                    {opt.label}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Chapter"
                value={selectedChapterId}
                disabled={!activeSyllabusSubject?.chapters.length}
                onChange={(e) => setSelectedChapterId(e.target.value)}
              >
                <option value="all">All</option>
                {activeSyllabusSubject?.chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </SelectField>
            </>
          )
        }
      >
        <button
          type="button"
          aria-pressed={recallMode}
          onClick={() => setRecallMode(!recallMode)}
          className={`h-9 px-4 rounded-full border flex items-center gap-2 text-sm font-bold transition ${
            recallMode ? 'bg-ink text-canvas border-ink' : 'border-line text-soft hover:text-ink'
          }`}
        >
          <EyeOff className="w-4 h-4" />
          Test Me
        </button>
        <IconButton
          icon={Bookmark}
          label="Only saved ones"
          aria-pressed={bookmarkedOnly}
          on={bookmarkedOnly}
          onClick={() => setBookmarkedOnly(!bookmarkedOnly)}
        />
      </ListToolbar>

      {libraryCount > 0 && (
        <div className="mb-3">
          <Chips
            label="Whose formulas"
            options={[
              { id: 'all', label: `All ${allFormulas.length}` },
              { id: 'personal', label: `Mine ${personalCount}` },
              { id: 'library', label: `Library ${libraryCount}` },
            ]}
            value={sourceFilter}
            onChange={setSourceFilter}
          />
        </div>
      )}

      {filteredFormulas.length === 0 ? (
        <Empty
          title={allFormulas.length === 0 ? 'No formulas yet.' : 'Nothing found.'}
          hint={allFormulas.length === 0 ? 'Add one, or select it on a web page.' : undefined}
        />
      ) : (
        <div className="space-y-2.5">
          {filteredFormulas.map((formula) => (
            <FormulaCard
              key={formula.id}
              formula={formula}
              chapterTitle={formula.chapterId ? chapterTitleMap.get(formula.chapterId) : undefined}
              recallMode={recallMode}
              onEdit={
                formula.isLibrary
                  ? undefined
                  : () => {
                      setEditingFormula(formula);
                      setEditorOpen(true);
                    }
              }
              onDelete={formula.isLibrary ? undefined : () => setDeleteTarget(formula)}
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

      <DeleteDialog
        title="Delete formula?"
        name={deleteTarget?.name}
        onClose={() => setDeleteTarget(null)}
        onDelete={async () => {
          if (!deleteTarget) return;
          await deleteFormula(deleteTarget.id);
          addToast({ type: 'info', message: 'Formula deleted' });
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
