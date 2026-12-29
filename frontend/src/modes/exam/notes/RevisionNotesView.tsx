import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ExternalLink, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { DeleteDialog, Facts, ListToolbar, RowMenu } from '@/panel/list';
import { Button, Card, Empty, SelectField } from '@/panel/ui';
import { cn } from '@/utils/cn';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
import { BookmarkButton } from '@/components/BookmarkButton';
import { RevisionNote } from '@/types';
import { RevisionNoteEditorModal } from './RevisionNoteEditorModal';
import { FormulaText, MathText } from '@/components/MathText';

interface RevisionNotesViewProps {
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  onConsumePrefill?: () => void;
}

export const RevisionNotesView: React.FC<RevisionNotesViewProps> = ({ prefillCapture, onConsumePrefill }) => {
  const {
    allRevisionNotes,
    syllabusSubjects,
    searchQuery,
    addRevisionNote,
    updateRevisionNote,
    deleteRevisionNote,
  } = useExamStore();

  const { addToast } = useToastStore();

  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<RevisionNote | null>(null);
  const [selectionPrefill, setSelectionPrefill] = useState<{
    text: string;
    url?: string;
    title?: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RevisionNote | null>(null);

  useEffect(() => {
    if (prefillCapture && prefillCapture.text.trim()) {
      setEditingNote(null);
      setSelectionPrefill(prefillCapture);
      setEditorOpen(true);
      onConsumePrefill?.();
    }
  }, [prefillCapture, onConsumePrefill]);

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    syllabusSubjects.forEach((s) => map.set(s.name.toLowerCase().trim(), s.name));
    allRevisionNotes.forEach((n) => {
      const k = n.subject.toLowerCase().trim();
      if (k && !map.has(k)) map.set(k, n.subject);
    });
    return Array.from(map.values()).sort();
  }, [syllabusSubjects, allRevisionNotes]);

  const activeSyllabusSubject = useMemo(() => {
    if (subjectFilter === 'all') return null;
    return (
      syllabusSubjects.find((s) => s.name.toLowerCase().trim() === subjectFilter.toLowerCase().trim()) || null
    );
  }, [syllabusSubjects, subjectFilter]);

  const filteredNotes = useMemo(() => {
    const sq = searchQuery.toLowerCase().trim();
    return allRevisionNotes.filter((n) => {
      if (
        subjectFilter !== 'all' &&
        n.subject.toLowerCase().trim() !== subjectFilter.toLowerCase().trim() &&
        n.subjectId !== activeSyllabusSubject?.id
      ) {
        return false;
      }
      if (chapterFilter !== 'all' && n.chapterId !== chapterFilter) {
        return false;
      }
      if (sq) {
        return (
          n.title.toLowerCase().includes(sq) ||
          n.summary.toLowerCase().includes(sq) ||
          n.subject.toLowerCase().includes(sq) ||
          n.topic.toLowerCase().includes(sq) ||
          (n.keyPoints || []).some((kp) => kp.toLowerCase().includes(sq)) ||
          (n.definitions || []).some(
            (d) => d.term.toLowerCase().includes(sq) || d.definition.toLowerCase().includes(sq),
          )
        );
      }
      return true;
    });
  }, [allRevisionNotes, subjectFilter, activeSyllabusSubject, chapterFilter, searchQuery]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openEditor = (prefill: { text: string } | null, note: RevisionNote | null = null) => {
    setEditingNote(note);
    setSelectionPrefill(prefill);
    setEditorOpen(true);
  };

  return (
    <div>
      <ListToolbar
        onAdd={() => openEditor(null)}
        filtersOn={subjectFilter !== 'all'}
        filters={
          subjectOptions.length > 0 && (
            <>
              <SelectField
                label="Subject"
                value={subjectFilter}
                onChange={(e) => {
                  setSubjectFilter(e.target.value);
                  setChapterFilter('all');
                }}
              >
                <option value="all">All</option>
                {subjectOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Chapter"
                value={chapterFilter}
                disabled={!activeSyllabusSubject?.chapters.length}
                onChange={(e) => setChapterFilter(e.target.value)}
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
        <Button icon={Sparkles} className="h-9" onClick={() => openEditor({ text: '' })}>
          From Text
        </Button>
      </ListToolbar>

      {filteredNotes.length === 0 ? (
        <Empty
          title={allRevisionNotes.length === 0 ? 'No notes yet.' : 'Nothing found.'}
          hint={allRevisionNotes.length === 0 ? 'Add one, or paste text and let AI write it.' : undefined}
        />
      ) : (
        <div className="space-y-2.5">
          {filteredNotes.map((note) => {
            const isExpanded = expandedIds.has(note.id);
            const points = note.keyPoints ?? [];
            return (
              <Card key={note.id}>
                <div className="flex items-start gap-1">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleExpand(note.id)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <span className="flex items-center gap-1.5 text-base font-extrabold tracking-tight leading-snug">
                      {note.title}
                      <ChevronDown
                        className={cn(
                          'w-4 h-4 shrink-0 text-soft transition-transform',
                          isExpanded && 'rotate-180',
                        )}
                      />
                    </span>
                    <Facts items={[note.subject, note.chapterTitle, note.topic]} />
                  </button>
                  <div className="flex -mr-2 -mt-1.5">
                    <BookmarkButton
                      contentId={note.id}
                      url={`anvil://exam/revision/${note.id}`}
                      title={note.title}
                      snippet={note.summary}
                      contentType="note"
                      tags={[note.subject, note.topic, 'exam']}
                    />
                    <RowMenu
                      label={`Options for ${note.title}`}
                      items={[
                        { icon: Pencil, label: 'Edit', onClick: () => openEditor(null, note) },
                        { icon: Trash2, label: 'Delete', onClick: () => setDeleteTarget(note), danger: true },
                      ]}
                    />
                  </div>
                </div>

                {note.summary && (
                  <p className="mt-2 text-sm leading-relaxed text-soft">
                    <MathText text={note.summary} />
                  </p>
                )}
                {points.length > 0 && (
                  <ul className="mt-2 pl-4 list-disc marker:text-accent space-y-1 text-sm leading-relaxed">
                    {(isExpanded ? points : points.slice(0, 3)).map((point, idx) => (
                      <li key={idx}>
                        <MathText text={point} />
                      </li>
                    ))}
                  </ul>
                )}
                {!isExpanded && points.length > 3 && (
                  <button
                    type="button"
                    onClick={() => toggleExpand(note.id)}
                    className="mt-2 text-sm font-bold text-accent"
                  >
                    {points.length - 3} more
                  </button>
                )}

                {isExpanded && (
                  <div className="mt-4 space-y-4 text-sm leading-relaxed">
                    {note.headings?.map((h, i) => (
                      <div key={i}>
                        <h3 className="font-extrabold">{h.heading}</h3>
                        {h.subheadings && h.subheadings.length > 0 && (
                          <p className="text-accent font-semibold">{h.subheadings.join(', ')}</p>
                        )}
                        {h.points?.length > 0 && (
                          <ul className="mt-1 pl-4 list-disc marker:text-accent space-y-1 text-soft">
                            {h.points.map((pt, j) => (
                              <li key={j}>
                                <MathText text={pt} />
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}

                    {note.definitions && note.definitions.length > 0 && (
                      <div>
                        <h3 className="font-extrabold">Definitions</h3>
                        {note.definitions.map((d, i) => (
                          <p key={i} className="mt-1 text-soft">
                            <strong className="text-ink">{d.term}</strong>
                            {d.definition && <MathText text={`: ${d.definition}`} />}
                          </p>
                        ))}
                      </div>
                    )}

                    {note.importantConcepts && note.importantConcepts.length > 0 && (
                      <div>
                        <h3 className="font-extrabold">Remember</h3>
                        <p className="mt-1 text-soft">
                          <MathText text={note.importantConcepts.join(', ')} />
                        </p>
                      </div>
                    )}

                    {note.examples && note.examples.length > 0 && (
                      <div>
                        <h3 className="font-extrabold">Examples</h3>
                        {note.examples.map((ex, i) => (
                          <p key={i} className="mt-1 text-soft">
                            <MathText text={ex} />
                          </p>
                        ))}
                      </div>
                    )}

                    {note.importantFormulas && note.importantFormulas.length > 0 && (
                      <div>
                        <h3 className="font-extrabold">Formulas</h3>
                        {note.importantFormulas.map((fm, i) => (
                          <code
                            key={i}
                            className="block mt-1.5 px-3 py-2 rounded-lg bg-raised text-accent [overflow-wrap:anywhere]"
                          >
                            <FormulaText formula={fm} />
                          </code>
                        ))}
                      </div>
                    )}

                    {note.sourceUrl && (
                      <a
                        href={note.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 font-bold text-accent"
                      >
                        <ExternalLink className="w-4 h-4 shrink-0" />
                        <span className="truncate">{note.sourceTitle || note.sourceUrl}</span>
                      </a>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Editor / AI Modal */}
      <RevisionNoteEditorModal
        isOpen={editorOpen}
        initialNote={editingNote}
        prefillCapture={selectionPrefill}
        syllabusSubjects={syllabusSubjects}
        onClose={() => {
          setEditorOpen(false);
          setEditingNote(null);
          setSelectionPrefill(null);
        }}
        onSubmit={async (note) => {
          if (editingNote) {
            await updateRevisionNote(editingNote.id, note);
            addToast({ type: 'success', message: `Updated "${note.title}"` });
          } else {
            await addRevisionNote(note);
            addToast({ type: 'success', message: `Saved "${note.title}"` });
          }
        }}
      />

      <DeleteDialog
        title="Delete note?"
        name={deleteTarget?.title}
        onClose={() => setDeleteTarget(null)}
        onDelete={async () => {
          if (!deleteTarget) return;
          await deleteRevisionNote(deleteTarget.id);
          addToast({ type: 'info', message: 'Note deleted' });
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
