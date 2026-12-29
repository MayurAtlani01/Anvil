import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileCheck,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
import { BookmarkButton } from '@/components/BookmarkButton';
import { Modal } from '@/components/Modal';
import { RevisionNote } from '@/types';
import { RevisionNoteEditorModal } from './RevisionNoteEditorModal';

interface RevisionNotesViewProps {
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  onConsumePrefill?: () => void;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
}

export const RevisionNotesView: React.FC<RevisionNotesViewProps> = ({
  prefillCapture,
  onConsumePrefill,
  isDark,
  accentColor,
  contrastText,
}) => {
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
      syllabusSubjects.find(
        (s) => s.name.toLowerCase().trim() === subjectFilter.toLowerCase().trim()
      ) || null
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
            (d) =>
              d.term.toLowerCase().includes(sq) || d.definition.toLowerCase().includes(sq)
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

  const selectClass = `px-2 py-1 rounded-lg text-[10px] font-semibold border focus:outline-none ${
    isDark
      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4]'
      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
  }`;

  return (
    <div className="space-y-3">
      {/* Header Toolbar */}
      <div
        className={`p-3 rounded-xl border space-y-2 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingNote(null);
              setSelectionPrefill({ text: '' });
              setEditorOpen(true);
            }}
            style={{
              backgroundColor: `${accentColor}18`,
              borderColor: `${accentColor}40`,
              color: accentColor,
            }}
            className="px-2.5 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span>AI from Text</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingNote(null);
              setSelectionPrefill(null);
              setEditorOpen(true);
            }}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Add Note</span>
          </button>
        </div>

        {subjectOptions.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setChapterFilter('all');
              }}
              className={selectClass}
            >
              <option value="all">All Subjects</option>
              {subjectOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={chapterFilter}
              disabled={!activeSyllabusSubject || activeSyllabusSubject.chapters.length === 0}
              onChange={(e) => setChapterFilter(e.target.value)}
              className={`${selectClass} disabled:opacity-50`}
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

      {/* Notes List / Empty State */}
      {filteredNotes.length === 0 ? (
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
            <FileCheck className="w-5 h-5" />
          </div>
          <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {allRevisionNotes.length === 0
              ? 'No Revision Notes Saved Yet'
              : 'No Matching Revision Notes'}
          </div>
          <p className={`text-[11px] max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Select text on any webpage in Exam Mode and click "Revision Notes", or create structured notes manually.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredNotes.map((note) => {
            const isExpanded = expandedIds.has(note.id);
            return (
              <div
                key={note.id}
                className={`p-3 rounded-xl border transition-colors space-y-2 ${
                  isDark
                    ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
                    : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleExpand(note.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`text-xs font-bold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                        {note.title}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5 shrink-0 text-[#73767C]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#73767C]" />
                      )}
                    </div>
                    <div className="mt-1">
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#12241C] text-[#34D399] font-medium border border-[#34D399]/25">
                        {note.subject}
                        {note.chapterTitle ? ` › ${note.chapterTitle}` : ''}
                        {note.topic ? ` • ${note.topic}` : ''}
                      </span>
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <BookmarkButton
                      contentId={note.id}
                      url={`anvil://exam/revision/${note.id}`}
                      title={note.title}
                      snippet={note.summary}
                      contentType="note"
                      tags={[note.subject, note.topic, 'exam']}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNote(note);
                        setSelectionPrefill(null);
                        setEditorOpen(true);
                      }}
                      title="Edit revision note"
                      className={`p-1 rounded cursor-pointer ${
                        isDark
                          ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#17191C]'
                          : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(note)}
                      title="Delete revision note"
                      className="p-1 rounded text-[#73767C] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {note.summary && (
                  <p className={`text-[11px] leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                    {note.summary}
                  </p>
                )}

                {/* Key Points Preview (always visible up to 3 when collapsed, all when expanded) */}
                {note.keyPoints && note.keyPoints.length > 0 && (
                  <div
                    className={`space-y-1 pl-3 border-l text-[10px] ${
                      isDark ? 'border-[#34D399]/30 text-[#D1D5DB]' : 'border-[#34D399]/40 text-[#374151]'
                    }`}
                  >
                    {(isExpanded ? note.keyPoints : note.keyPoints.slice(0, 3)).map((p, idx) => (
                      <div key={idx}>• {p}</div>
                    ))}
                  </div>
                )}

                {/* Expanded Structured Sections */}
                {isExpanded && (
                  <div className="space-y-2.5 pt-1.5 border-t border-zinc-200/60 dark:border-zinc-800">
                    {note.headings && note.headings.length > 0 && (
                      <div className="space-y-1.5">
                        {note.headings.map((h, i) => (
                          <div
                            key={i}
                            className={`p-2 rounded-lg border space-y-1 ${
                              isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                            }`}
                          >
                            <div className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                              {h.heading}
                            </div>
                            {h.subheadings && h.subheadings.length > 0 && (
                              <div className="text-[9px] font-semibold" style={{ color: accentColor }}>
                                {h.subheadings.join(' • ')}
                              </div>
                            )}
                            {h.points && h.points.length > 0 && (
                              <ul className={`space-y-0.5 text-[10px] ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
                                {h.points.map((pt, j) => (
                                  <li key={j}>• {pt}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {note.definitions && note.definitions.length > 0 && (
                      <div className="space-y-1">
                        <div className={`text-[9px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                          Definitions
                        </div>
                        {note.definitions.map((d, i) => (
                          <div key={i} className={`text-[10px] ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
                            <strong style={{ color: accentColor }}>{d.term}</strong>
                            {d.definition ? `: ${d.definition}` : ''}
                          </div>
                        ))}
                      </div>
                    )}

                    {note.importantConcepts && note.importantConcepts.length > 0 && (
                      <div className="space-y-1">
                        <div className={`text-[9px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                          Important Concepts
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {note.importantConcepts.map((c, i) => (
                            <span
                              key={i}
                              className="text-[9px] px-1.5 py-0.5 rounded border"
                              style={{
                                backgroundColor: `${accentColor}14`,
                                borderColor: `${accentColor}30`,
                                color: accentColor,
                              }}
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {note.examples && note.examples.length > 0 && (
                      <div className="space-y-1">
                        <div className={`text-[9px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                          Examples
                        </div>
                        {note.examples.map((ex, i) => (
                          <div
                            key={i}
                            className={`p-2 rounded border text-[10px] ${
                              isDark ? 'bg-[#0D0F10] border-[#24272B] text-[#D1D5DB]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#374151]'
                            }`}
                          >
                            {ex}
                          </div>
                        ))}
                      </div>
                    )}

                    {note.importantFormulas && note.importantFormulas.length > 0 && (
                      <div className="space-y-1">
                        <div className={`text-[9px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                          Formulas
                        </div>
                        {note.importantFormulas.map((fm, i) => (
                          <div
                            key={i}
                            className={`p-1.5 rounded font-mono text-[10px] border ${
                              isDark ? 'bg-[#0D0F10] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                            }`}
                            style={{ color: accentColor }}
                          >
                            {fm}
                          </div>
                        ))}
                      </div>
                    )}

                    {note.sourceUrl && (
                      <a
                        href={note.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold hover:underline"
                        style={{ color: accentColor }}
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{note.sourceTitle || note.sourceUrl}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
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
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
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

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Revision Note?"
        description="This action cannot be undone."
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
                await deleteRevisionNote(deleteTarget.id);
                addToast({ type: 'info', message: `Deleted "${deleteTarget.title}"` });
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
          Delete revision note <strong>{deleteTarget?.title}</strong>?
        </p>
      </Modal>
    </div>
  );
};
