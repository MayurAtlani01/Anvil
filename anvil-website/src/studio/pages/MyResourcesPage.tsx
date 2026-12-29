import React, { useState } from 'react';
import { Eye, Loader2, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  Button,
  Chip,
  Empty,
  Field,
  H2,
  IconButton,
  INPUT,
  Modal,
  More,
  Notice,
  Panel,
  Title,
} from '@/studio/components/ui';
import { studioApi } from '@/studio/services/studioApi';
import { useStudioStore } from '@/studio/store/useStudioStore';
import { buildResourceMetadataPatch, validateClientPdfSize } from '@/studio/utils/studioReliability';
import type { ResourceType, StudioResource } from '@/studio/types/studio';

const TYPE_LABELS: Record<ResourceType, string> = {
  study_material: 'Study material',
  notes: 'Notes',
  pyq: 'Past paper',
  question_bank: 'Question bank',
  syllabus: 'Syllabus',
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const MyResourcesPage: React.FC = () => {
  const {
    subjects,
    resources,
    addSubject,
    removeSubject,
    upsertResource,
    removeResource,
    refreshAll,
  } = useStudioStore();
  const [deletingSubjectId, setDeletingSubjectId] = useState<string | null>(null);
  const [deletingResourceId, setDeletingResourceId] = useState<string | null>(null);
  const maxMb = useStudioStore((s) => s.capabilities?.maxPdfMb) ?? 10;
  const activeBlobUrlsRef = React.useRef<string[]>([]);

  React.useEffect(() => {
    return () => {
      for (const u of activeBlobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      activeBlobUrlsRef.current = [];
    };
  }, []);

  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectCode, setNewSubjectCode] = useState('');
  const [creatingSubject, setCreatingSubject] = useState(false);
  const [addingSubject, setAddingSubject] = useState(false);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [resourceType, setResourceType] = useState<ResourceType>('study_material');
  const [university, setUniversity] = useState('');
  const [course, setCourse] = useState('');
  const [semester, setSemester] = useState('');
  const [examYear, setExamYear] = useState('');
  const [paperCode, setPaperCode] = useState('');

  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const [editingResource, setEditingResource] = useState<StudioResource | null>(null);
  const [editYear, setEditYear] = useState('');
  const [editUniversity, setEditUniversity] = useState('');
  const [editChapters, setEditChapters] = useState('');

  const handleCreateSubject = async () => {
    if (!newSubjectName.trim()) return;
    setCreatingSubject(true);
    setLocalError(null);
    try {
      const created = await studioApi.createSubject({
        name: newSubjectName.trim(),
        code: newSubjectCode.trim() || undefined,
      });
      addSubject(created);
      setSelectedSubjectId(created.id);
      setNewSubjectName('');
      setNewSubjectCode('');
      setAddingSubject(false);
      void refreshAll();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not add the subject.');
    } finally {
      setCreatingSubject(false);
    }
  };

  const handleAddFiles = (files: FileList | null) => {
    if (!files) return;
    const incoming = Array.from(files);
    const pdfs: File[] = [];
    for (const f of incoming) {
      if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
        setLocalError(`Skipped "${f.name}" — only PDF files are supported.`);
        continue;
      }
      const sizeCheck = validateClientPdfSize(f, maxMb);
      if (!sizeCheck.valid) {
        setLocalError(sizeCheck.error || `"${f.name}" exceeds size limit.`);
        continue;
      }
      if (!pendingFiles.some((existing) => existing.name === f.name && existing.size === f.size)) {
        pdfs.push(f);
      }
    }
    if (pdfs.length) {
      setPendingFiles((prev) => [...prev, ...pdfs]);
    }
  };

  const handleUploadBatch = async () => {
    if (pendingFiles.length === 0) return;
    setUploading(true);
    setLocalError(null);
    let successCount = 0;

    for (let i = 0; i < pendingFiles.length; i += 1) {
      const file = pendingFiles[i];
      setUploadStatusMsg(`Reading ${i + 1} of ${pendingFiles.length}…`);
      try {
        const res = await studioApi.uploadResource({
          file,
          subjectId: selectedSubjectId || undefined,
          resourceType,
          university: university.trim() || undefined,
          course: course.trim() || undefined,
          semester: semester.trim() || undefined,
          examYear: examYear.trim() ? Number(examYear.trim()) : undefined,
          paperCode: paperCode.trim() || undefined,
        });
        upsertResource(res);
        successCount += 1;
      } catch (err) {
        setLocalError(
          `Failed on "${file.name}": ${err instanceof Error ? err.message : 'Upload failed'}`
        );
      }
    }

    setUploadStatusMsg(
      successCount > 0 ? `${successCount} PDF${successCount === 1 ? '' : 's'} added.` : null
    );
    setPendingFiles([]);
    setUploading(false);
    void refreshAll();
  };

  const handlePreviewPdf = async (resourceId: string) => {
    try {
      const blobUrl = await studioApi.fetchResourceBlobUrl(resourceId);
      activeBlobUrlsRef.current.push(blobUrl);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => {
        URL.revokeObjectURL(blobUrl);
        activeBlobUrlsRef.current = activeBlobUrlsRef.current.filter((u) => u !== blobUrl);
      }, 60_000);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not open this PDF.');
    }
  };

  const openMetadataEditor = (res: StudioResource) => {
    setEditingResource(res);
    setEditYear(res.examYear ? String(res.examYear) : '');
    setEditUniversity(res.university || '');
    setEditChapters((res.extractedChapters || []).join(', '));
  };

  const handleSaveMetadata = async () => {
    if (!editingResource) return;
    try {
      const updated = await studioApi.updateResourceMetadata(
        editingResource.id,
        buildResourceMetadataPatch({
          examYearInput: editYear,
          universityInput: editUniversity,
          chaptersInput: editChapters,
          metadataConfirmed: true,
        })
      );
      upsertResource(updated);
      setEditingResource(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not save the details.');
    }
  };

  const handleDeleteSubject = async (id: string) => {
    if (deletingSubjectId || !window.confirm('Delete this subject?')) return;
    setDeletingSubjectId(id);
    setLocalError(null);
    try {
      await studioApi.deleteSubject(id);
      removeSubject(id);
      setSelectedSubjectId('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not delete the subject.');
    } finally {
      setDeletingSubjectId(null);
    }
  };

  const handleDeleteResource = async (id: string) => {
    if (deletingResourceId || !window.confirm('Delete this PDF?')) return;
    setDeletingResourceId(id);
    setLocalError(null);
    try {
      await studioApi.deleteResource(id);
      removeResource(id);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not delete this PDF.');
    } finally {
      setDeletingResourceId(null);
    }
  };

  const selectedSubject = subjects.find((s) => s.id === selectedSubjectId);
  // The chosen subject also filters the list.
  const shown = resources.filter((r) => !selectedSubjectId || r.subjectId === selectedSubjectId);

  return (
    <>
      <Title lead="Your" word="PDFs.">
        Papers are made from what you add here.
      </Title>
      {localError && <Notice>{localError}</Notice>}

      <Panel className="space-y-6">
        <div className="space-y-3">
          <H2>Subject</H2>
          <div className="flex flex-wrap items-center gap-2">
            {subjects.map((s) => (
              <Chip key={s.id} on={s.id === selectedSubjectId} onClick={() => setSelectedSubjectId(s.id === selectedSubjectId ? '' : s.id)}>
                {s.name}
              </Chip>
            ))}
            {subjects.length > 0 && !addingSubject && (
              <Button look="quiet" className="h-11 px-3" onClick={() => setAddingSubject(true)}>
                <Plus className="w-4 h-4" /> New
              </Button>
            )}
            {selectedSubject && (
              <IconButton
                title={`Delete ${selectedSubject.name}`}
                disabled={deletingSubjectId === selectedSubject.id}
                onClick={() => void handleDeleteSubject(selectedSubject.id)}
              >
                <Trash2 className="w-4 h-4" />
              </IconButton>
            )}
          </div>
          {(addingSubject || subjects.length === 0) && (
            <form
              className="flex gap-2 max-w-lg"
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateSubject();
              }}
            >
              <input
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                placeholder="Subject name"
                aria-label="Subject name"
                className={INPUT}
              />
              <input
                value={newSubjectCode}
                onChange={(e) => setNewSubjectCode(e.target.value)}
                placeholder="Code"
                aria-label="Subject code (optional)"
                className={`${INPUT} max-w-24`}
              />
              <Button type="submit" className="h-12" disabled={creatingSubject || !newSubjectName.trim()}>
                Add
              </Button>
            </form>
          )}
        </div>

        <div className="space-y-3">
          <H2>What is it?</H2>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(TYPE_LABELS) as ResourceType[]).map((type) => (
              <Chip key={type} on={type === resourceType} onClick={() => setResourceType(type)}>
                {TYPE_LABELS[type]}
              </Chip>
            ))}
          </div>
        </div>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleAddFiles(e.dataTransfer.files);
          }}
          className={`block rounded-3xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors focus-within:border-[#FF6B5A] ${
            isDragging ? 'border-[#FF6B5A] bg-[#FF6B5A]/10' : 'border-[#3A3A3A] hover:border-[#FF6B5A]/60'
          }`}
        >
          <Upload className="w-8 h-8 mx-auto mb-3 text-[#FF6B5A]" />
          <span className="block font-extrabold tracking-tight text-xl">Drop PDFs here</span>
          <span className="block text-sm text-[#A7A7A7] mt-1">or click to choose · up to {maxMb} MB each</span>
          <input
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="sr-only"
            onChange={(e) => {
              handleAddFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>

        {pendingFiles.length > 0 && (
          <div className="space-y-3">
            <ul className="text-sm divide-y divide-[#2A2A2A]">
              {pendingFiles.map((f, idx) => (
                <li key={`${f.name}-${idx}`} className="flex items-center gap-3 py-1">
                  <span className="flex-1 truncate">{f.name}</span>
                  <span className="text-[#A7A7A7]">{formatFileSize(f.size)}</span>
                  <IconButton
                    title={`Remove ${f.name}`}
                    disabled={uploading}
                    onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X className="w-4 h-4" />
                  </IconButton>
                </li>
              ))}
            </ul>
            <More label="Add details (optional)">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <Field label="University">
                  <input value={university} onChange={(e) => setUniversity(e.target.value)} className={INPUT} />
                </Field>
                <Field label="Course">
                  <input value={course} onChange={(e) => setCourse(e.target.value)} className={INPUT} />
                </Field>
                <Field label="Semester">
                  <input value={semester} onChange={(e) => setSemester(e.target.value)} className={INPUT} />
                </Field>
                <Field label="Year">
                  <input type="number" value={examYear} onChange={(e) => setExamYear(e.target.value)} className={INPUT} />
                </Field>
                <Field label="Paper code">
                  <input value={paperCode} onChange={(e) => setPaperCode(e.target.value)} className={INPUT} />
                </Field>
              </div>
            </More>
            <Button onClick={() => void handleUploadBatch()} disabled={uploading}>
              {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
              {uploading ? uploadStatusMsg : `Upload ${pendingFiles.length} PDF${pendingFiles.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        )}
        {!uploading && uploadStatusMsg && (
          <p role="status" className="text-sm font-semibold text-[#34D399]">
            {uploadStatusMsg}
          </p>
        )}
      </Panel>

      {shown.length === 0 ? (
        <Empty>{selectedSubject ? `No PDFs in ${selectedSubject.name} yet.` : 'No PDFs yet.'}</Empty>
      ) : (
        <ul className="space-y-3">
          {shown.map((res) => {
            const facts = [
              subjects.find((s) => s.id === res.subjectId)?.name,
              TYPE_LABELS[res.resourceType] || res.resourceType,
              res.examYear,
              `${res.pageCount} page${res.pageCount === 1 ? '' : 's'}`,
            ].filter(Boolean);
            return (
              <li key={res.id} className="rounded-3xl bg-[#1B1B1B]/80 border border-[#2A2A2A] px-5 py-4">
                <div className="flex items-center gap-1">
                  <div className="flex-1 min-w-0 pr-2">
                    <h3 className="font-bold truncate">{res.filename}</h3>
                    <p className="text-sm text-[#A7A7A7] truncate">{facts.join(' · ')}</p>
                  </div>
                  <IconButton title="View PDF" onClick={() => void handlePreviewPdf(res.id)}>
                    <Eye className="w-4 h-4" />
                  </IconButton>
                  <IconButton title="Edit details" onClick={() => openMetadataEditor(res)}>
                    <Pencil className="w-4 h-4" />
                  </IconButton>
                  <IconButton title="Delete PDF" disabled={deletingResourceId === res.id} onClick={() => void handleDeleteResource(res.id)}>
                    <Trash2 className="w-4 h-4" />
                  </IconButton>
                </div>
                {res.extractionWarnings.length > 0 && <p className="mt-2 text-sm text-amber-300">{res.extractionWarnings.join(' ')}</p>}
              </li>
            );
          })}
        </ul>
      )}

      {editingResource && (
        <Modal title="Edit details" onClose={() => setEditingResource(null)}>
          <Field label="University">
            <input value={editUniversity} onChange={(e) => setEditUniversity(e.target.value)} className={INPUT} />
          </Field>
          <Field label="Year">
            <input type="number" value={editYear} onChange={(e) => setEditYear(e.target.value)} className={INPUT} />
          </Field>
          <Field label="Chapters, separated by commas">
            <textarea rows={3} value={editChapters} onChange={(e) => setEditChapters(e.target.value)} className={`${INPUT} h-auto py-3`} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button look="plain" onClick={() => setEditingResource(null)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveMetadata()}>Save</Button>
          </div>
        </Modal>
      )}
    </>
  );
};
