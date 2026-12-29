import React, { useState, useEffect } from 'react';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { Button, Chips, Empty } from '@/panel/ui';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
import { Modal } from '@/components/Modal';
import { SyllabusChapter, SyllabusSubject, SyllabusTopic } from '@/types';
import { calculateOverallSyllabusProgress } from './progressUtils';
import { SubjectCard } from './SubjectCard';
import { SubjectModal } from './SubjectModal';
import { ChapterModal } from './ChapterModal';
import { TopicModal } from './TopicModal';
import { SyllabusImportModal } from './SyllabusImportModal';

interface SyllabusTrackerProps {
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  onConsumePrefill?: () => void;
  searchQuery: string;
}

export const SyllabusTracker: React.FC<SyllabusTrackerProps> = ({
  prefillCapture,
  onConsumePrefill,
  searchQuery,
}) => {
  const {
    syllabusSubjects,
    isSyllabusLoading,
    syllabusError,
    loadSyllabus,
    addSubject,
    updateSubject,
    deleteSubject,
    addChapter,
    updateChapter,
    deleteChapter,
    moveChapter,
    addTopic,
    updateTopic,
    deleteTopic,
    toggleTopicCompletion,
    importSyllabusStructure,
  } = useExamStore();

  const { addToast } = useToastStore();

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importCapture, setImportCapture] = useState<{
    text: string;
    url?: string;
    title?: string;
  } | null>(null);

  useEffect(() => {
    if (prefillCapture && prefillCapture.text.trim()) {
      setImportCapture(prefillCapture);
      setImportModalOpen(true);
      onConsumePrefill?.();
    }
  }, [prefillCapture, onConsumePrefill]);

  const [topicFilter, setTopicFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [expandedSubjectIds, setExpandedSubjectIds] = useState<Set<string>>(new Set());
  const [expandedChapterIds, setExpandedChapterIds] = useState<Set<string>>(new Set());

  // Modals state
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SyllabusSubject | null>(null);

  const [chapterModalState, setChapterModalState] = useState<{
    open: boolean;
    subject: SyllabusSubject | null;
    editingChapter: SyllabusChapter | null;
  }>({ open: false, subject: null, editingChapter: null });

  const [topicModalState, setTopicModalState] = useState<{
    open: boolean;
    subjectId: string;
    chapter: SyllabusChapter | null;
    editingTopic: SyllabusTopic | null;
  }>({ open: false, subjectId: '', chapter: null, editingTopic: null });

  const [deleteConfirm, setDeleteConfirm] = useState<{
    type: 'subject' | 'chapter';
    subjectId: string;
    chapterId?: string;
    title: string;
    detail: string;
  } | null>(null);

  const hasAutoExpandedRef = React.useRef(false);

  useEffect(() => {
    loadSyllabus();
  }, [loadSyllabus]);

  // Auto-expand first subject ONCE on initial load so user can still collapse all subjects
  useEffect(() => {
    if (!hasAutoExpandedRef.current && syllabusSubjects.length > 0) {
      hasAutoExpandedRef.current = true;
      if (expandedSubjectIds.size === 0) {
        setExpandedSubjectIds(new Set([syllabusSubjects[0].id]));
        if (syllabusSubjects[0].chapters.length > 0) {
          setExpandedChapterIds(new Set([syllabusSubjects[0].chapters[0].id]));
        }
      }
    }
  }, [syllabusSubjects]);

  const overall = calculateOverallSyllabusProgress(syllabusSubjects);
  const pendingCount = overall.total - overall.completed;
  const sq = searchQuery.trim().toLowerCase();

  const filteredSubjects = syllabusSubjects.filter((sub) => {
    if (!sq) return true;
    const matchesSub =
      sub.name.toLowerCase().includes(sq) ||
      (sub.code && sub.code.toLowerCase().includes(sq)) ||
      (sub.description && sub.description.toLowerCase().includes(sq));
    if (matchesSub) return true;
    return sub.chapters.some(
      (ch) =>
        ch.title.toLowerCase().includes(sq) ||
        ch.topics.some(
          (t) => t.title.toLowerCase().includes(sq) || (t.notes && t.notes.toLowerCase().includes(sq)),
        ),
    );
  });

  const toggleSubjectExpand = (subjectId: string) => {
    setExpandedSubjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(subjectId)) next.delete(subjectId);
      else next.add(subjectId);
      return next;
    });
  };

  const toggleChapterExpand = (chapterId: string) => {
    setExpandedChapterIds((prev) => {
      const next = new Set(prev);
      if (next.has(chapterId)) next.delete(chapterId);
      else next.add(chapterId);
      return next;
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    if (deleteConfirm.type === 'subject') {
      await deleteSubject(deleteConfirm.subjectId);
      addToast({ type: 'info', message: `Deleted subject "${deleteConfirm.title}"` });
    } else if (deleteConfirm.type === 'chapter' && deleteConfirm.chapterId) {
      await deleteChapter(deleteConfirm.subjectId, deleteConfirm.chapterId);
      addToast({ type: 'info', message: `Deleted chapter "${deleteConfirm.title}"` });
    }
    setDeleteConfirm(null);
  };

  const openNewSubject = () => {
    setEditingSubject(null);
    setSubjectModalOpen(true);
  };

  return (
    <div className="space-y-3">
      {syllabusSubjects.length > 0 && (
        <>
          <div className="flex items-center gap-3">
            <div className="anvil-exam-progress-track flex-1 bg-raised">
              <div
                className="anvil-exam-progress-fill bg-accent"
                style={{ width: `${overall.percentage}%` }}
              />
            </div>
            <span className="text-base font-black text-accent">{overall.percentage}%</span>
          </div>
          <Chips
            label="Which topics"
            options={[
              { id: 'all', label: `All ${overall.total}` },
              { id: 'pending', label: `Left ${pendingCount}` },
              { id: 'completed', label: `Done ${overall.completed}` },
            ]}
            value={topicFilter}
            onChange={setTopicFilter}
          />
        </>
      )}

      {/* Error State */}
      {syllabusError && (
        <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{syllabusError}</span>
        </div>
      )}

      {isSyllabusLoading && syllabusSubjects.length === 0 && (
        <p className="py-10 text-center text-sm text-soft">Loading...</p>
      )}

      {!isSyllabusLoading && syllabusSubjects.length === 0 && (
        <Empty title="Nothing here yet." hint="Add a subject, then its chapters and topics.">
          <Button kind="main" icon={Plus} onClick={openNewSubject}>
            Add Subject
          </Button>
        </Empty>
      )}

      {syllabusSubjects.length > 0 && filteredSubjects.length === 0 && <Empty title="Nothing found." />}

      {/* Subject Cards */}
      <div className="space-y-2.5">
        {filteredSubjects.map((subject) => (
          <SubjectCard
            key={subject.id}
            subject={subject}
            isExpanded={Boolean(sq) || expandedSubjectIds.has(subject.id)}
            expandedChapterIds={sq ? new Set(subject.chapters.map((c) => c.id)) : expandedChapterIds}
            topicFilter={topicFilter}
            searchQuery={searchQuery}
            onToggleSubjectExpand={() => toggleSubjectExpand(subject.id)}
            onToggleChapterExpand={toggleChapterExpand}
            onEditSubject={() => {
              setEditingSubject(subject);
              setSubjectModalOpen(true);
            }}
            onDeleteSubject={() => {
              const chCount = subject.chapters.length;
              const topCount = subject.chapters.reduce((sum, c) => sum + c.topics.length, 0);
              setDeleteConfirm({
                type: 'subject',
                subjectId: subject.id,
                title: subject.name,
                detail: `This will permanently delete "${subject.name}" (${chCount} ${
                  chCount === 1 ? 'chapter' : 'chapters'
                }, ${topCount} ${topCount === 1 ? 'topic' : 'topics'}).`,
              });
            }}
            onAddChapter={() => setChapterModalState({ open: true, subject, editingChapter: null })}
            onEditChapter={(chapter) =>
              setChapterModalState({ open: true, subject, editingChapter: chapter })
            }
            onDeleteChapter={(chapter) => {
              const topCount = chapter.topics.length;
              setDeleteConfirm({
                type: 'chapter',
                subjectId: subject.id,
                chapterId: chapter.id,
                title: chapter.title,
                detail: `This will permanently delete "${chapter.title}" (${topCount} ${
                  topCount === 1 ? 'topic' : 'topics'
                }).`,
              });
            }}
            onMoveChapter={(chapterId, dir) => moveChapter(subject.id, chapterId, dir)}
            onAddTopic={(chapterId) => {
              const ch = subject.chapters.find((c) => c.id === chapterId) || null;
              setTopicModalState({
                open: true,
                subjectId: subject.id,
                chapter: ch,
                editingTopic: null,
              });
            }}
            onEditTopic={(chapterId, topic) => {
              const ch = subject.chapters.find((c) => c.id === chapterId) || null;
              setTopicModalState({
                open: true,
                subjectId: subject.id,
                chapter: ch,
                editingTopic: topic,
              });
            }}
            onDeleteTopic={async (chapterId, topicId) => {
              await deleteTopic(subject.id, chapterId, topicId);
              addToast({ type: 'info', message: 'Topic removed' });
            }}
            onToggleTopic={(chapterId, topicId) => toggleTopicCompletion(subject.id, chapterId, topicId)}
          />
        ))}
      </div>

      {syllabusSubjects.length > 0 && (
        <Button icon={Plus} wide onClick={openNewSubject}>
          Add Subject
        </Button>
      )}

      {/* Subject Create/Edit Modal */}
      <SubjectModal
        isOpen={subjectModalOpen}
        initialSubject={editingSubject}
        onClose={() => {
          setSubjectModalOpen(false);
          setEditingSubject(null);
        }}
        onSubmit={async (data) => {
          if (editingSubject) {
            await updateSubject(editingSubject.id, data);
            addToast({ type: 'success', message: `Updated "${data.name}"` });
          } else {
            const created = await addSubject(data);
            setExpandedSubjectIds((prev) => new Set(prev).add(created.id));
            addToast({ type: 'success', message: `Created subject "${data.name}"` });
          }
        }}
      />

      {/* Chapter Create/Edit Modal */}
      <ChapterModal
        isOpen={chapterModalState.open}
        subjectName={chapterModalState.subject?.name}
        initialChapter={chapterModalState.editingChapter}
        onClose={() => setChapterModalState({ open: false, subject: null, editingChapter: null })}
        onSubmit={async (data) => {
          if (!chapterModalState.subject) return;
          if (chapterModalState.editingChapter) {
            await updateChapter(chapterModalState.subject.id, chapterModalState.editingChapter.id, data);
            addToast({ type: 'success', message: `Updated chapter "${data.title}"` });
          } else {
            const created = await addChapter(chapterModalState.subject.id, data);
            setExpandedSubjectIds((prev) => new Set(prev).add(chapterModalState.subject!.id));
            setExpandedChapterIds((prev) => new Set(prev).add(created.id));
            addToast({ type: 'success', message: `Added chapter "${data.title}"` });
          }
        }}
      />

      {/* Topic Create/Edit Modal */}
      <TopicModal
        isOpen={topicModalState.open}
        chapterTitle={topicModalState.chapter?.title}
        initialTopic={topicModalState.editingTopic}
        onClose={() =>
          setTopicModalState({
            open: false,
            subjectId: '',
            chapter: null,
            editingTopic: null,
          })
        }
        onSubmit={async (data) => {
          if (!topicModalState.subjectId || !topicModalState.chapter) return;
          if (topicModalState.editingTopic) {
            await updateTopic(
              topicModalState.subjectId,
              topicModalState.chapter.id,
              topicModalState.editingTopic.id,
              data,
            );
            addToast({ type: 'success', message: `Updated topic "${data.title}"` });
          } else {
            await addTopic(topicModalState.subjectId, topicModalState.chapter.id, data);
            setExpandedChapterIds((prev) => new Set(prev).add(topicModalState.chapter!.id));
            addToast({ type: 'success', message: `Added topic "${data.title}"` });
          }
        }}
      />

      {/* Syllabus Import Preview Modal */}
      <SyllabusImportModal
        isOpen={importModalOpen}
        prefillCapture={importCapture}
        syllabusSubjects={syllabusSubjects}
        onClose={() => {
          setImportModalOpen(false);
          setImportCapture(null);
        }}
        onManualCreateSubject={() => {
          setEditingSubject(null);
          setSubjectModalOpen(true);
        }}
        onImport={async (input) => {
          const summary = await importSyllabusStructure(input);
          setExpandedSubjectIds((prev) => new Set(prev).add(summary.subjectId));
          addToast({
            type: 'success',
            message: `Imported ${summary.addedChapters} chapters & ${summary.addedTopics} topics into ${summary.subjectName}${
              summary.skippedDuplicates > 0 ? ` (${summary.skippedDuplicates} duplicates skipped)` : ''
            }`,
          });
        }}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteConfirm)}
        onClose={() => setDeleteConfirm(null)}
        title={`Delete ${deleteConfirm?.type === 'subject' ? 'Subject' : 'Chapter'}?`}
        description="This action cannot be undone."
        maxWidth="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteConfirm(null)}
              className="px-3 py-1.5 text-xs rounded-md text-soft hover:bg-raised"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="px-3.5 py-1.5 text-xs font-bold rounded-md bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </>
        }
      >
        <p className="text-xs leading-relaxed text-ink">{deleteConfirm?.detail}</p>
      </Modal>
    </div>
  );
};
