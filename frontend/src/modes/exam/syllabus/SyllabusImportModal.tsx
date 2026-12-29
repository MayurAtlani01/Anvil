import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button, Chips, IconButton, fieldClass, labelClass } from '@/panel/ui';
import { Modal } from '@/components/Modal';
import { ParsedSyllabusChapterDraft, SyllabusSubject } from '@/types';
import { parseSyllabusFromText } from '../utils/contentExtractors';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';

interface SyllabusImportModalProps {
  isOpen: boolean;
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  syllabusSubjects: SyllabusSubject[];
  onClose: () => void;
  onManualCreateSubject: (suggestedName?: string) => void;
  onImport: (input: {
    targetSubjectId?: string;
    newSubjectName?: string;
    newSubjectCode?: string;
    chapters: Array<{ title: string; topics: string[] }>;
  }) => Promise<void>;
}

export const SyllabusImportModal: React.FC<SyllabusImportModalProps> = ({
  isOpen,
  prefillCapture,
  syllabusSubjects,
  onClose,
  onManualCreateSubject,
  onImport,
}) => {
  const [targetMode, setTargetMode] = useState<'existing' | 'new'>('new');
  const [targetSubjectId, setTargetSubjectId] = useState('');
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectCode, setNewSubjectCode] = useState('');
  const [chapters, setChapters] = useState<ParsedSyllabusChapterDraft[]>([]);
  const [isRecognizable, setIsRecognizable] = useState(true);
  const [unrecognizableReason, setUnrecognizableReason] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  useEffect(() => {
    if (!isOpen || !prefillCapture) return;
    setIsImporting(false);

    const parsed = parseSyllabusFromText(prefillCapture.text, prefillCapture.title);
    const match = suggestSyllabusMatch(subjectsRef.current, prefillCapture);

    setIsRecognizable(parsed.isRecognizable);
    setUnrecognizableReason(parsed.reason || null);
    setChapters(parsed.chapters);
    setNewSubjectCode('');

    if (match.subjectId && match.confidence !== 'none') {
      setTargetMode('existing');
      setTargetSubjectId(match.subjectId);
      setNewSubjectName(parsed.detectedSubjectName || match.subjectName || '');
    } else if (subjectsRef.current.length > 0 && parsed.isRecognizable) {
      // Default to new subject unless user selects existing
      setTargetMode('new');
      setTargetSubjectId(subjectsRef.current[0].id);
      setNewSubjectName(parsed.detectedSubjectName || '');
    } else {
      setTargetMode('new');
      setTargetSubjectId('');
      setNewSubjectName(parsed.detectedSubjectName || '');
    }
  }, [isOpen, prefillCapture]);

  const existingSubject = useMemo(
    () => (targetMode === 'existing' ? syllabusSubjects.find((s) => s.id === targetSubjectId) || null : null),
    [targetMode, syllabusSubjects, targetSubjectId],
  );

  const duplicateLookup = useMemo(() => {
    if (!existingSubject) {
      return new Map<string, Set<string>>();
    }
    const map = new Map<string, Set<string>>();
    for (const ch of existingSubject.chapters) {
      map.set(ch.title.toLowerCase().trim(), new Set(ch.topics.map((t) => t.title.toLowerCase().trim())));
    }
    return map;
  }, [existingSubject]);

  const includedCount = useMemo(() => chapters.filter((c) => c.include && c.title.trim()).length, [chapters]);

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isImporting || includedCount === 0) return;
    if (targetMode === 'existing' && !targetSubjectId) return;
    if (targetMode === 'new' && !newSubjectName.trim()) return;

    setIsImporting(true);
    try {
      await onImport({
        targetSubjectId: targetMode === 'existing' ? targetSubjectId : undefined,
        newSubjectName: targetMode === 'new' ? newSubjectName.trim() : undefined,
        newSubjectCode: targetMode === 'new' ? newSubjectCode.trim() || undefined : undefined,
        chapters: chapters
          .filter((c) => c.include && c.title.trim())
          .map((c) => ({
            title: c.title.trim(),
            topics: c.topics.map((t) => t.trim()).filter(Boolean),
          })),
      });
      onClose();
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add this syllabus"
      footer={
        <>
          {!isRecognizable && (
            <Button
              kind="main"
              className="flex-1"
              onClick={() => {
                onClose();
                onManualCreateSubject(newSubjectName.trim() || undefined);
              }}
            >
              Add Subject Myself
            </Button>
          )}

          {isRecognizable && (
            <Button
              kind="main"
              className="flex-1"
              type="submit"
              form="anvil-exam-syllabus-import-form"
              disabled={
                isImporting ||
                includedCount === 0 ||
                (targetMode === 'new' && !newSubjectName.trim()) ||
                (targetMode === 'existing' && !targetSubjectId)
              }
            >
              Add {includedCount} {includedCount === 1 ? 'Chapter' : 'Chapters'}
            </Button>
          )}
        </>
      }
    >
      <form id="anvil-exam-syllabus-import-form" onSubmit={handleImportSubmit} className="space-y-4">
        {!isRecognizable ? (
          <p className="text-sm leading-relaxed text-soft">{unrecognizableReason}</p>
        ) : (
          <>
            {/* Target Subject Mode */}
            <div className="space-y-3">
              {syllabusSubjects.length > 0 && (
                <Chips
                  label="Where to put it"
                  options={[
                    { id: 'existing', label: 'Into my subject' },
                    { id: 'new', label: 'New subject' },
                  ]}
                  value={targetMode}
                  onChange={setTargetMode}
                />
              )}

              {targetMode === 'existing' ? (
                <label className={labelClass}>
                  Subject
                  <select
                    value={targetSubjectId}
                    onChange={(e) => setTargetSubjectId(e.target.value)}
                    className={fieldClass}
                  >
                    {syllabusSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.chapters.length} chapters)
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className={labelClass}>Name</label>
                    <input
                      type="text"
                      value={newSubjectName}
                      onChange={(e) => setNewSubjectName(e.target.value)}
                      placeholder="e.g. Operating Systems"
                      className={fieldClass}
                    />
                  </div>
                  <label className={labelClass}>
                    Code
                    <input
                      type="text"
                      value={newSubjectCode}
                      onChange={(e) => setNewSubjectCode(e.target.value)}
                      placeholder="CS-301"
                      className={fieldClass}
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Editable Extracted Chapters & Topics */}
            <div className="space-y-2 ">
              {chapters.map((ch, cIdx) => {
                const existingTopicsSet = duplicateLookup.get(ch.title.toLowerCase().trim());
                const chapterExists = Boolean(existingTopicsSet);
                return (
                  <div
                    key={ch.id}
                    className={`rounded-xl border border-line p-3 ${!ch.include ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={ch.include}
                        onChange={() =>
                          setChapters((prev) =>
                            prev.map((item, i) => (i === cIdx ? { ...item, include: !item.include } : item)),
                          )
                        }
                        className="w-4 h-4 accent-accent shrink-0"
                      />
                      <input
                        type="text"
                        value={ch.title}
                        onChange={(e) =>
                          setChapters((prev) =>
                            prev.map((item, i) => (i === cIdx ? { ...item, title: e.target.value } : item)),
                          )
                        }
                        className={`${fieldClass} !mt-0 !font-bold`}
                      />
                      {chapterExists && <span className="text-xs text-faint shrink-0">merges</span>}
                      <IconButton
                        icon={X}
                        label="Leave out chapter"
                        onClick={() => setChapters((prev) => prev.filter((_, i) => i !== cIdx))}
                      />
                    </div>

                    {ch.topics.length > 0 && (
                      <div className="pl-7 mt-2 space-y-1.5">
                        {ch.topics.map((topicTitle, tIdx) => {
                          const isDup = Boolean(existingTopicsSet?.has(topicTitle.toLowerCase().trim()));
                          return (
                            <div key={tIdx} className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={topicTitle}
                                onChange={(e) =>
                                  setChapters((prev) =>
                                    prev.map((item, i) => {
                                      if (i !== cIdx) return item;
                                      const nextTopics = [...item.topics];
                                      nextTopics[tIdx] = e.target.value;
                                      return { ...item, topics: nextTopics };
                                    }),
                                  )
                                }
                                className={`${fieldClass} !mt-0 !py-1.5`}
                              />
                              {isDup && <span className="text-xs text-faint shrink-0">have it</span>}
                              <IconButton
                                icon={X}
                                label="Leave out topic"
                                onClick={() =>
                                  setChapters((prev) =>
                                    prev.map((item, i) =>
                                      i === cIdx
                                        ? {
                                            ...item,
                                            topics: item.topics.filter((_, j) => j !== tIdx),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </form>
    </Modal>
  );
};
