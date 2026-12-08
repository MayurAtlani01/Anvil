import React, { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { SyllabusChapter } from '@/types';

interface ChapterModalProps {
  isOpen: boolean;
  subjectName?: string;
  initialChapter?: SyllabusChapter | null;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onClose: () => void;
  onSubmit: (data: { title: string; description?: string }) => Promise<void>;
}

export const ChapterModal: React.FC<ChapterModalProps> = ({
  isOpen,
  subjectName,
  initialChapter,
  isDark,
  accentColor,
  contrastText,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTitle(initialChapter?.title || '');
      setDescription(initialChapter?.description || '');
      setIsSaving(false);
    }
  }, [isOpen, initialChapter]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isSaving) return;
    setIsSaving(true);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim() || undefined,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialChapter ? 'Edit Chapter' : 'New Chapter'}
      description={
        subjectName ? `Inside ${subjectName}` : 'Organize syllabus topics into chapters.'
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
              isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
            }`}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="anvil-exam-chapter-form"
            disabled={isSaving || !title.trim()}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{initialChapter ? 'Save Changes' : 'Add Chapter'}</span>
          </button>
        </>
      }
    >
      <form id="anvil-exam-chapter-form" onSubmit={handleSave} className="space-y-3 text-xs">
        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Chapter Title *
          </label>
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Process Synchronization & Deadlocks"
            className={`w-full p-2 rounded-md text-xs focus:outline-none border ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
            }`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Notes / Scope (Optional)
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Weightage, key focus areas..."
            className={`w-full p-2 rounded-md text-xs focus:outline-none resize-none border ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
            }`}
          />
        </div>
      </form>
    </Modal>
  );
};
