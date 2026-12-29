import React, { useState, useEffect } from 'react';
import { Button, fieldClass, labelClass } from '@/panel/ui';
import { Modal } from '@/components/Modal';
import { SyllabusChapter } from '@/types';

interface ChapterModalProps {
  isOpen: boolean;
  subjectName?: string;
  initialChapter?: SyllabusChapter | null;
  onClose: () => void;
  onSubmit: (data: { title: string; description?: string }) => Promise<void>;
}

export const ChapterModal: React.FC<ChapterModalProps> = ({
  isOpen,
  subjectName,
  initialChapter,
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
      footer={
        <>
          <Button
            kind="main"
            className="flex-1"
            type="submit"
            form="anvil-exam-chapter-form"
            disabled={isSaving || !title.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="anvil-exam-chapter-form" onSubmit={handleSave} className="space-y-4">
        <label className={labelClass}>
          Chapter Title
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Process Synchronization & Deadlocks"
            className={fieldClass}
          />
        </label>

        <label className={labelClass}>
          Notes / Scope, optional
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={fieldClass}
          />
        </label>
      </form>
    </Modal>
  );
};
