import React, { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import { Modal } from '@/components/Modal';
import { SyllabusSubject } from '@/types';

interface SubjectModalProps {
  isOpen: boolean;
  initialSubject?: SyllabusSubject | null;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onClose: () => void;
  onSubmit: (data: { name: string; code?: string; description?: string }) => Promise<void>;
}

export const SubjectModal: React.FC<SubjectModalProps> = ({
  isOpen,
  initialSubject,
  isDark,
  accentColor,
  contrastText,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName(initialSubject?.name || '');
      setCode(initialSubject?.code || '');
      setDescription(initialSubject?.description || '');
      setIsSaving(false);
    }
  }, [isOpen, initialSubject]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;
    setIsSaving(true);
    try {
      await onSubmit({
        name: name.trim(),
        code: code.trim() || undefined,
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
      title={initialSubject ? 'Edit Subject' : 'New Subject'}
      description={
        initialSubject
          ? 'Update subject name, optional code, or description.'
          : 'Add a subject to organize your exam syllabus.'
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
            form="anvil-exam-subject-form"
            disabled={isSaving || !name.trim()}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{initialSubject ? 'Save Changes' : 'Create Subject'}</span>
          </button>
        </>
      }
    >
      <form id="anvil-exam-subject-form" onSubmit={handleSave} className="space-y-3 text-xs">
        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Subject Name *
          </label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Operating Systems"
            className={`w-full p-2 rounded-md text-xs focus:outline-none border ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
            }`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Subject Code (Optional)
          </label>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. CS-301"
            className={`w-full p-2 rounded-md text-xs font-mono focus:outline-none border ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
            }`}
          />
        </div>

        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Description (Optional)
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Exam scope, reference textbook, or target notes..."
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
