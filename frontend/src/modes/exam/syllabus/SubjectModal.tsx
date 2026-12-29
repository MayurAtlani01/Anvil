import React, { useState, useEffect } from 'react';
import { Button, fieldClass, labelClass } from '@/panel/ui';
import { Modal } from '@/components/Modal';
import { SyllabusSubject } from '@/types';

interface SubjectModalProps {
  isOpen: boolean;
  initialSubject?: SyllabusSubject | null;
  onClose: () => void;
  onSubmit: (data: { name: string; code?: string; description?: string }) => Promise<void>;
}

export const SubjectModal: React.FC<SubjectModalProps> = ({ isOpen, initialSubject, onClose, onSubmit }) => {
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
      footer={
        <>
          <Button
            kind="main"
            className="flex-1"
            type="submit"
            form="anvil-exam-subject-form"
            disabled={isSaving || !name.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="anvil-exam-subject-form" onSubmit={handleSave} className="space-y-4">
        <label className={labelClass}>
          Name
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Operating Systems"
            className={fieldClass}
          />
        </label>

        <label className={labelClass}>
          Code, optional
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. CS-301"
            className={fieldClass}
          />
        </label>

        <label className={labelClass}>
          Note, optional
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
