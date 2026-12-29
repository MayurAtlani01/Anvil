import React, { useState, useEffect } from 'react';
import { Button, fieldClass, labelClass } from '@/panel/ui';
import { Modal } from '@/components/Modal';
import { SyllabusTopic } from '@/types';

interface TopicModalProps {
  isOpen: boolean;
  chapterTitle?: string;
  initialTopic?: SyllabusTopic | null;
  onClose: () => void;
  onSubmit: (data: { title: string; notes?: string }) => Promise<void>;
}

export const TopicModal: React.FC<TopicModalProps> = ({
  isOpen,
  chapterTitle,
  initialTopic,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTitle(initialTopic?.title || '');
      setNotes(initialTopic?.notes || '');
      setIsSaving(false);
    }
  }, [isOpen, initialTopic]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || isSaving) return;
    setIsSaving(true);
    try {
      await onSubmit({
        title: title.trim(),
        notes: notes.trim() || undefined,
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
      title={initialTopic ? 'Edit Topic' : 'New Topic'}
      description={chapterTitle ? `In chapter: ${chapterTitle}` : 'Add a subtopic to track.'}
      footer={
        <>
          <Button
            kind="main"
            className="flex-1"
            type="submit"
            form="anvil-exam-topic-form"
            disabled={isSaving || !title.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="anvil-exam-topic-form" onSubmit={handleSave} className="space-y-4">
        <label className={labelClass}>
          Topic Title
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Banker's Algorithm & Resource Allocation"
            className={fieldClass}
          />
        </label>

        <label className={labelClass}>
          Study Note, optional
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Practice numerical examples from Ch. 7"
            className={fieldClass}
          />
        </label>
      </form>
    </Modal>
  );
};
