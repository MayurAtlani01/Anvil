import React, { useState } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import { Note } from '@/types';
import { useNotesStore } from '@/store/useNotesStore';
import { useFlashcardsStore } from '@/store/useFlashcardsStore';
import { useReadingStore } from '@/store/useReadingStore';
import { useToastStore } from '@/store/useToastStore';
import { formatDate, truncate } from '@/utils/cn';
import { urlsMatchExact } from '@/utils/urlSafety';
import { pageUrl } from '@/config/pageUrl';
import { Button, Card, Chips, Empty, IconButton, TextArea, TextField } from '@/panel/ui';
import { Modal } from './Modal';

interface NotesProps {
  currentUrl?: string;
  searchQuery?: string;
}

export const Notes: React.FC<NotesProps> = ({ currentUrl, searchQuery = '' }) => {
  const { notes, createNote, deleteNote } = useNotesStore();
  const { createFlashcard } = useFlashcardsStore();
  const { addToast } = useToastStore();

  const [isCreating, setIsCreating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [scope, setScope] = useState<'current' | 'all'>('all');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');

  const onThisPage = notes.filter((n) => currentUrl && urlsMatchExact(n.url, currentUrl));
  const q = searchQuery.toLowerCase();
  const shown = (scope === 'current' ? onThisPage : notes).filter(
    (n) =>
      !q ||
      [n.content, n.selectionText, n.pageTitle, ...n.tags].some((text) =>
        (text || '').toLowerCase().includes(q),
      ),
  );

  const attempt = async (action: () => Promise<unknown>, done: string, failed: string) => {
    try {
      await action();
      addToast({ type: 'success', message: done });
      return true;
    } catch {
      addToast({ type: 'error', message: failed });
      return false;
    }
  };

  const handleSave = async () => {
    if (!content.trim() || isSaving) return;
    setIsSaving(true);
    const saved = await attempt(
      () =>
        createNote({
          url: pageUrl(currentUrl || undefined),
          pageTitle: useReadingStore.getState().pageTitle || 'My note',
          content: content.trim(),
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      'Note saved',
      'Could not save the note. Try again.',
    );
    setIsSaving(false);
    if (!saved) return;
    setContent('');
    setTags('');
    setIsCreating(false);
  };

  const handleMakeCard = (note: Note) =>
    attempt(
      () =>
        createFlashcard({
          front: note.selectionText || `Key idea from: ${note.pageTitle || 'my note'}`,
          back: note.content,
          sourceMode: 'reading',
          contentType: 'note',
        }),
      'Flashcard saved',
      'Could not save the flashcard. Try again.',
    );

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3">
        <Chips
          label="Which notes"
          options={[
            { id: 'all', label: `All ${notes.length}` },
            { id: 'current', label: `This page ${onThisPage.length}` },
          ]}
          value={scope}
          onChange={setScope}
        />
        <Button kind="main" icon={Plus} className="h-9" onClick={() => setIsCreating(true)}>
          Add
        </Button>
      </div>

      {shown.length === 0 ? (
        <Empty
          title={q ? 'Nothing found.' : 'No notes here yet.'}
          hint={q ? undefined : 'Select text on a web page, then press Note.'}
        />
      ) : (
        <ul className="space-y-2.5">
          {shown.map((note) => (
            <li key={note.id}>
              <Card>
                {note.selectionText && (
                  <blockquote className="mb-2 pl-3 border-l-2 border-accent text-xs text-soft">
                    {truncate(note.selectionText, 140)}
                  </blockquote>
                )}
                <p className="text-sm font-medium leading-relaxed text-ink whitespace-pre-line [overflow-wrap:anywhere]">
                  {note.content}
                </p>
                <div className="flex items-center justify-between gap-2 mt-2 -mb-2 -mr-2">
                  <p className="min-w-0 truncate text-xs text-faint">
                    {[formatDate(note.createdAt), ...note.tags].join(' · ')}
                  </p>
                  <span className="flex shrink-0">
                    <IconButton
                      icon={Layers}
                      label="Make flashcard"
                      onClick={() => void handleMakeCard(note)}
                    />
                    <IconButton
                      icon={Trash2}
                      label="Delete note"
                      onClick={() =>
                        void attempt(
                          () => deleteNote(note.id),
                          'Note deleted',
                          'Could not delete it. Try again.',
                        )
                      }
                    />
                  </span>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Modal
        isOpen={isCreating}
        onClose={() => setIsCreating(false)}
        title="New note"
        footer={
          <Button kind="main" wide disabled={!content.trim() || isSaving} onClick={() => void handleSave()}>
            Save Note
          </Button>
        }
      >
        <div className="space-y-4">
          <TextArea
            label="Note"
            rows={5}
            autoFocus
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <TextField
            label="Tags, optional"
            placeholder="Physics, Unit 2"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
};
