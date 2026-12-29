import React, { useState, useEffect } from 'react';
import { AlertCircle, BookMarked, Plus, Trash2 } from 'lucide-react';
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
  isDark: boolean;
  accentColor: string;
  contrastText: string;
}

export const SyllabusTracker: React.FC<SyllabusTrackerProps> = ({
  prefillCapture,
  onConsumePrefill,
  searchQuery,
  isDark,
  accentColor,
  contrastText,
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
          (t) =>
            t.title.toLowerCase().includes(sq) ||
            (t.notes && t.notes.toLowerCase().includes(sq))
        )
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

  return (
    <div className="space-y-3">
      {/* Overall Syllabus Progress Banner */}
      <div
        className={`p-3 rounded-xl border space-y-2 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
              Overall Syllabus Progress
            </div>
            <div className={`text-[10px] mt-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
              {overall.completed} completed • {pendingCount} pending ({overall.total} total)
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingSubject(null);
              setSubjectModalOpen(true);
            }}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-2.5 py-1.5 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer shadow-xs"
          >
            <Plus className="w-3 h-3" />
            <span>Add Subject</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className="anvil-exam-progress-track flex-1"
            style={{ backgroundColor: isDark ? '#17191C' : '#E5E7EB' }}
          >
            <div
              className="anvil-exam-progress-fill"
              style={{
                width: `${overall.percentage}%`,
                backgroundColor: accentColor,
              }}
            />
          </div>
          <span className="text-[11px] font-mono font-bold shrink-0" style={{ color: accentColor }}>
            {overall.percentage}%
          </span>
        </div>

        {/* Status Filter Chips */}
        {syllabusSubjects.length > 0 && (
          <div className="flex items-center gap-1 pt-0.5">
            {(
              [
                { id: 'all', label: `All (${overall.total})` },
                { id: 'pending', label: `Pending (${pendingCount})` },
                { id: 'completed', label: `Completed (${overall.completed})` },
              ] as const
            ).map((f) => {
              const active = topicFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTopicFilter(f.id)}
                  style={
                    active
                      ? {
                          backgroundColor: `${accentColor}18`,
                          borderColor: `${accentColor}40`,
                          color: accentColor,
                        }
                      : undefined
                  }
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors cursor-pointer ${
                    active
                      ? ''
                      : isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD] hover:text-[#F5F5F4]'
                      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Error State */}
      {syllabusError && (
        <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 text-[11px] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{syllabusError}</span>
        </div>
      )}

      {/* Loading State */}
      {isSyllabusLoading && syllabusSubjects.length === 0 && (
        <div
          className={`p-4 rounded-xl border text-center text-[11px] ${
            isDark ? 'bg-[#111315] border-[#292C30] text-[#A7A9AD]' : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#6B7280]'
          }`}
        >
          Loading your syllabus...
        </div>
      )}

      {/* Empty State */}
      {!isSyllabusLoading && syllabusSubjects.length === 0 && (
        <div
          className={`p-5 rounded-2xl border text-center space-y-2.5 my-1 ${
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
            <BookMarked className="w-5 h-5" />
          </div>
          <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            No Syllabus Subjects Yet
          </div>
          <p className={`text-[11px] max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Add your subjects, break them into chapters and topics, and track your completion progress.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingSubject(null);
              setSubjectModalOpen(true);
            }}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create First Subject</span>
          </button>
        </div>
      )}

      {/* Search Empty State */}
      {syllabusSubjects.length > 0 && filteredSubjects.length === 0 && (
        <div
          className={`p-4 rounded-xl border text-center text-[11px] ${
            isDark ? 'bg-[#111315] border-[#292C30] text-[#A7A9AD]' : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#6B7280]'
          }`}
        >
          No syllabus subjects, chapters, or topics match "{searchQuery}".
        </div>
      )}

      {/* Subject Cards */}
      <div className="space-y-2.5">
        {filteredSubjects.map((subject) => (
          <SubjectCard
            key={subject.id}
            subject={subject}
            isExpanded={Boolean(sq) || expandedSubjectIds.has(subject.id)}
            expandedChapterIds={
              sq
                ? new Set(subject.chapters.map((c) => c.id))
                : expandedChapterIds
            }
            topicFilter={topicFilter}
            searchQuery={searchQuery}
            isDark={isDark}
            accentColor={accentColor}
            contrastText={contrastText}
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
            onAddChapter={() =>
              setChapterModalState({ open: true, subject, editingChapter: null })
            }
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
            onToggleTopic={(chapterId, topicId) =>
              toggleTopicCompletion(subject.id, chapterId, topicId)
            }
          />
        ))}
      </div>

      {/* Subject Create/Edit Modal */}
      <SubjectModal
        isOpen={subjectModalOpen}
        initialSubject={editingSubject}
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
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
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
        onClose={() =>
          setChapterModalState({ open: false, subject: null, editingChapter: null })
        }
        onSubmit={async (data) => {
          if (!chapterModalState.subject) return;
          if (chapterModalState.editingChapter) {
            await updateChapter(
              chapterModalState.subject.id,
              chapterModalState.editingChapter.id,
              data
            );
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
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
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
              data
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
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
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
              className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
                isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="px-3.5 py-1.5 text-xs font-bold rounded bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </>
        }
      >
        <p className={`text-xs leading-relaxed ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
          {deleteConfirm?.detail}
        </p>
      </Modal>
    </div>
  );
};
