import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  Plus,
  Trash2,
} from 'lucide-react';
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
  isDark: boolean;
  accentColor: string;
  contrastText: string;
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
  isDark,
  accentColor,
  contrastText,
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
    () =>
      targetMode === 'existing'
        ? syllabusSubjects.find((s) => s.id === targetSubjectId) || null
        : null,
    [targetMode, syllabusSubjects, targetSubjectId]
  );

  const duplicateLookup = useMemo(() => {
    if (!existingSubject) {
      return new Map<string, Set<string>>();
    }
    const map = new Map<string, Set<string>>();
    for (const ch of existingSubject.chapters) {
      map.set(
        ch.title.toLowerCase().trim(),
        new Set(ch.topics.map((t) => t.title.toLowerCase().trim()))
      );
    }
    return map;
  }, [existingSubject]);

  const includedCount = useMemo(
    () => chapters.filter((c) => c.include && c.title.trim()).length,
    [chapters]
  );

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

  const inputClass = `w-full p-2 rounded-md text-xs focus:outline-none border ${
    isDark
      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
      : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
  }`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Import Syllabus Structure"
      description="Review extracted chapters and topics before importing into your Syllabus Tracker."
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

          {!isRecognizable && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onManualCreateSubject(newSubjectName.trim() || undefined);
              }}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-3.5 py-1.5 text-xs font-bold rounded shadow-subtle flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Subject Manually</span>
            </button>
          )}

          {isRecognizable && (
            <button
              type="submit"
              form="anvil-exam-syllabus-import-form"
              disabled={
                isImporting ||
                includedCount === 0 ||
                (targetMode === 'new' && !newSubjectName.trim()) ||
                (targetMode === 'existing' && !targetSubjectId)
              }
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Import {includedCount} Chapter{includedCount === 1 ? '' : 's'}</span>
            </button>
          )}
        </>
      }
    >
      <form id="anvil-exam-syllabus-import-form" onSubmit={handleImportSubmit} className="space-y-3 text-xs">
        {!isRecognizable ? (
          <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 space-y-2 text-[11px] text-amber-300">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{unrecognizableReason}</span>
            </div>
            <p className={`text-[10px] ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
              Your existing subjects and progress remain untouched.
            </p>
          </div>
        ) : (
          <>
            {/* Target Subject Mode */}
            <div
              className={`p-2.5 rounded-xl border space-y-2 ${
                isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
              }`}
            >
              <div className="flex items-center gap-2">
                {syllabusSubjects.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTargetMode('existing')}
                    style={
                      targetMode === 'existing'
                        ? {
                            backgroundColor: `${accentColor}18`,
                            borderColor: `${accentColor}45`,
                            color: accentColor,
                          }
                        : undefined
                    }
                    className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                      targetMode === 'existing'
                        ? ''
                        : isDark
                        ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                        : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563]'
                    }`}
                  >
                    Add to Existing Subject
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTargetMode('new')}
                  style={
                    targetMode === 'new'
                      ? {
                          backgroundColor: `${accentColor}18`,
                          borderColor: `${accentColor}45`,
                          color: accentColor,
                        }
                      : undefined
                  }
                  className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    targetMode === 'new'
                      ? ''
                      : isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563]'
                  }`}
                >
                  Create New Subject
                </button>
              </div>

              {targetMode === 'existing' ? (
                <div>
                  <label className={`block text-[10px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                    Destination Subject (Existing progress preserved; duplicates skipped)
                  </label>
                  <select
                    value={targetSubjectId}
                    onChange={(e) => setTargetSubjectId(e.target.value)}
                    className={inputClass}
                  >
                    {syllabusSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.chapters.length} chapters)
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className={`block text-[10px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                      New Subject Name *
                    </label>
                    <input
                      type="text"
                      value={newSubjectName}
                      onChange={(e) => setNewSubjectName(e.target.value)}
                      placeholder="e.g. Operating Systems"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                      Code
                    </label>
                    <input
                      type="text"
                      value={newSubjectCode}
                      onChange={(e) => setNewSubjectCode(e.target.value)}
                      placeholder="CS-301"
                      className={inputClass}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Editable Extracted Chapters & Topics */}
            <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
              {chapters.map((ch, cIdx) => {
                const existingTopicsSet = duplicateLookup.get(ch.title.toLowerCase().trim());
                const chapterExists = Boolean(existingTopicsSet);
                return (
                  <div
                    key={ch.id}
                    className={`p-2.5 rounded-xl border space-y-2 ${
                      isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
                    } ${!ch.include ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={ch.include}
                        onChange={() =>
                          setChapters((prev) =>
                            prev.map((item, i) =>
                              i === cIdx ? { ...item, include: !item.include } : item
                            )
                          )
                        }
                        className="cursor-pointer shrink-0"
                      />
                      <BookMarked className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
                      <input
                        type="text"
                        value={ch.title}
                        onChange={(e) =>
                          setChapters((prev) =>
                            prev.map((item, i) =>
                              i === cIdx ? { ...item, title: e.target.value } : item
                            )
                          )
                        }
                        className={`${inputClass} font-semibold`}
                      />
                      {chapterExists && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-semibold shrink-0">
                          Merge
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setChapters((prev) => prev.filter((_, i) => i !== cIdx))}
                        className="p-1 text-[#73767C] hover:text-rose-500 cursor-pointer shrink-0"
                        title="Remove chapter"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {ch.topics.length > 0 && (
                      <div className="pl-6 space-y-1">
                        {ch.topics.map((topicTitle, tIdx) => {
                          const isDup = Boolean(
                            existingTopicsSet?.has(topicTitle.toLowerCase().trim())
                          );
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
                                    })
                                  )
                                }
                                className={`${inputClass} py-1 text-[11px]`}
                              />
                              {isDup && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-500/20 text-[#A7A9AD] shrink-0">
                                  Duplicate
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setChapters((prev) =>
                                    prev.map((item, i) =>
                                      i === cIdx
                                        ? {
                                            ...item,
                                            topics: item.topics.filter((_, j) => j !== tIdx),
                                          }
                                        : item
                                    )
                                  )
                                }
                                className="p-0.5 text-[#73767C] hover:text-rose-500 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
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
