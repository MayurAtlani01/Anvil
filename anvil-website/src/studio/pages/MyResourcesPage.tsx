import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  FolderPlus,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { studioApi } from '@/studio/services/studioApi';
import { useStudioStore } from '@/studio/store/useStudioStore';
import {
  buildResourceMetadataPatch,
  validateClientPdfSize,
} from '@/studio/utils/studioReliability';
import type { ResourceType, StudioResource } from '@/studio/types/studio';

const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  syllabus: 'University Syllabus',
  pyq: 'Previous Year Paper (PYQ)',
  question_bank: 'Question Bank',
  notes: 'Lecture Notes',
  study_material: 'Study Material',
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

  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [editingResource, setEditingResource] = useState<StudioResource | null>(null);
  const [editYear, setEditYear] = useState('');
  const [editUniversity, setEditUniversity] = useState('');
  const [editChapters, setEditChapters] = useState('');

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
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
      void refreshAll();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to create subject.');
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
      setUploadStatusMsg(`Uploading & extracting ${i + 1} of ${pendingFiles.length}: ${file.name}`);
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
      successCount > 0 ? `Uploaded ${successCount} resource(s). Review detected metadata below.` : null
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
      setLocalError(err instanceof Error ? err.message : 'Failed to open PDF preview.');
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
      setLocalError(err instanceof Error ? err.message : 'Failed to update metadata.');
    }
  };

  const filteredResources = resources.filter(
    (r) => filterSubject === 'all' || r.subjectId === filterSubject
  );

  return (
    <div className="space-y-6">
      {localError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200">
          {localError}
        </div>
      )}

      {/* Subject Manager */}
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-[#34D399]" />
            <span>Subjects</span>
          </h2>
          <span className="text-xs text-[#9CA3AF]">{subjects.length} subject(s)</span>
        </div>

        <form onSubmit={handleCreateSubject} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={newSubjectName}
            onChange={(e) => setNewSubjectName(e.target.value)}
            placeholder="Subject name (e.g. Data Structures & Algorithms)"
            className="flex-1 rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#34D399]"
          />
          <input
            type="text"
            value={newSubjectCode}
            onChange={(e) => setNewSubjectCode(e.target.value)}
            placeholder="Code (optional, e.g. CS301)"
            className="sm:w-44 rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-2 text-xs text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#34D399]"
          />
          <button
            type="submit"
            disabled={creatingSubject || !newSubjectName.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Subject</span>
          </button>
        </form>

        {subjects.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {subjects.map((subj) => (
              <div
                key={subj.id}
                className="inline-flex items-center gap-2 rounded-lg bg-[#171B22] border border-[#252A34] px-3 py-1.5 text-xs"
              >
                <span className="font-medium text-white">{subj.name}</span>
                {subj.code && <span className="text-[10px] font-mono text-[#9CA3AF]">{subj.code}</span>}
                <button
                  type="button"
                  disabled={deletingSubjectId === subj.id}
                  onClick={async () => {
                    if (deletingSubjectId) return;
                    setDeletingSubjectId(subj.id);
                    setLocalError(null);
                    try {
                      await studioApi.deleteSubject(subj.id);
                      removeSubject(subj.id);
                    } catch (err) {
                      setLocalError(
                        err instanceof Error ? err.message : 'Failed to delete subject.'
                      );
                    } finally {
                      setDeletingSubjectId(null);
                    }
                  }}
                  className="text-[#6B7280] hover:text-rose-400 disabled:opacity-40"
                  title="Delete subject"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Multi-PDF Upload Dropzone */}
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-white">Upload Study PDFs</h2>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Upload syllabus PDFs, PYQs, lecture notes, or question banks. Text and chapters are parsed automatically.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">Subject</label>
            <select
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
            >
              <option value="">Unassigned Subject</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">Resource Type</label>
            <select
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value as ResourceType)}
              className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
            >
              {Object.entries(RESOURCE_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">University / Board (Optional)</label>
            <input
              type="text"
              value={university}
              onChange={(e) => setUniversity(e.target.value)}
              placeholder="e.g. Mumbai University"
              className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Year</label>
              <input
                type="number"
                value={examYear}
                onChange={(e) => setExamYear(e.target.value)}
                placeholder="2024"
                className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-2.5 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Paper Code</label>
              <input
                type="text"
                value={paperCode}
                onChange={(e) => setPaperCode(e.target.value)}
                placeholder="CSC402"
                className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-2.5 py-2 text-xs text-white"
              />
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={course}
            onChange={(e) => setCourse(e.target.value)}
            placeholder="Course / Branch (optional, e.g. B.E. Computer Engineering)"
            className="rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={semester}
            onChange={(e) => setSemester(e.target.value)}
            placeholder="Semester (optional, e.g. Sem IV)"
            className="rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
          />
        </div>

        <div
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
          className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
            isDragging
              ? 'border-[#34D399] bg-[#34D399]/10'
              : 'border-[#252A34] bg-[#171B22]/60 hover:border-[#353C4A]'
          }`}
        >
          <Upload className="w-7 h-7 text-[#34D399] mx-auto mb-2" />
          <div className="text-xs font-semibold text-white">
            Drag & drop PDF files here, or{' '}
            <label className="text-[#34D399] underline cursor-pointer">
              browse files
              <input
                type="file"
                accept=".pdf,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => handleAddFiles(e.target.files)}
              />
            </label>
          </div>
          <p className="text-[11px] text-[#6B7280] mt-1">
            Supports multiple PDFs (up to {maxMb} MB each). Files are stored privately in workspace storage.
          </p>
        </div>

        {pendingFiles.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                Ready to Upload ({pendingFiles.length})
              </span>
              <button
                type="button"
                onClick={handleUploadBatch}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{uploading ? 'Processing...' : 'Upload & Extract'}</span>
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {pendingFiles.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 flex items-center justify-between text-xs"
                >
                  <span className="truncate text-white">{f.name}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-[#9CA3AF]">{formatFileSize(f.size)}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-[#6B7280] hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {uploadStatusMsg && (
          <div className="text-xs text-[#34D399] font-medium">{uploadStatusMsg}</div>
        )}
      </div>

      {/* Saved Resources List */}
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-white">Saved Study Library ({filteredResources.length})</h2>
          <select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {filteredResources.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#252A34] p-8 text-center text-xs text-[#9CA3AF]">
            No study PDFs uploaded yet. Add syllabus, lecture notes, or PYQ papers above.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredResources.map((res) => {
              const subj = subjects.find((s) => s.id === res.subjectId);
              return (
                <div
                  key={res.id}
                  className="rounded-xl bg-[#171B22] border border-[#252A34] p-4 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <FileText className="w-4 h-4 text-[#34D399] shrink-0" />
                        <span className="text-sm font-semibold text-white truncate">{res.filename}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#1D222B] border border-[#252A34] text-[#9CA3AF]">
                          {RESOURCE_TYPE_LABELS[res.resourceType] || res.resourceType}
                        </span>
                        {res.extractionStatus === 'scanned' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            Scanned PDF
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-[#34D399]/15 text-[#34D399]">
                            <CheckCircle2 className="w-3 h-3" />
                            Extracted ({res.pageCount}p)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] flex flex-wrap gap-x-3 gap-y-1">
                        <span>{formatFileSize(res.fileSizeBytes)}</span>
                        {subj && <span>Subject: {subj.name}</span>}
                        {res.examYear && <span>Year: {res.examYear}</span>}
                        {res.university && <span>University: {res.university}</span>}
                        <span>{res.extractedChapters.length} chapters detected</span>
                        <span>{res.extractedQuestions.length} questions parsed</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePreviewPdf(res.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1D222B] border border-[#252A34] text-[11px] text-[#E5E7EB] hover:border-[#34D399]/50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openMetadataEditor(res)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#1D222B] border border-[#252A34] text-[11px] text-[#E5E7EB] hover:border-[#34D399]/50"
                      >
                        {res.metadataConfirmed ? 'Edit Metadata' : 'Confirm Metadata'}
                      </button>
                      <button
                        type="button"
                        disabled={deletingResourceId === res.id}
                        onClick={async () => {
                          if (deletingResourceId) return;
                          setDeletingResourceId(res.id);
                          setLocalError(null);
                          try {
                            await studioApi.deleteResource(res.id);
                            removeResource(res.id);
                          } catch (err) {
                            setLocalError(
                              err instanceof Error ? err.message : 'Failed to delete resource.'
                            );
                          } finally {
                            setDeletingResourceId(null);
                          }
                        }}
                        className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
                        title="Delete resource"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {res.extractionWarnings.length > 0 && (
                    <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                      {res.extractionWarnings.join(' ')}
                    </div>
                  )}

                  {res.extractedChapters.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {res.extractedChapters.slice(0, 8).map((ch, idx) => (
                        <span
                          key={idx}
                          className="text-[10px] px-2 py-0.5 rounded bg-[#12151A] border border-[#252A34] text-[#9CA3AF]"
                        >
                          {ch}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Metadata Edit Modal */}
      {editingResource && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">
              Review Detected Metadata — {editingResource.filename}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">University / Board</label>
                <input
                  type="text"
                  value={editUniversity}
                  onChange={(e) => setEditUniversity(e.target.value)}
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Examination Year</label>
                <input
                  type="number"
                  value={editYear}
                  onChange={(e) => setEditYear(e.target.value)}
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">
                  Detected Chapters / Units (comma-separated)
                </label>
                <textarea
                  rows={3}
                  value={editChapters}
                  onChange={(e) => setEditChapters(e.target.value)}
                  className="w-full rounded-xl bg-[#171B22] border border-[#252A34] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingResource(null)}
                className="px-3.5 py-2 rounded-xl bg-[#171B22] border border-[#252A34] text-xs text-[#9CA3AF]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveMetadata}
                className="px-4 py-2 rounded-xl bg-[#34D399] text-[#0B0D10] text-xs font-bold"
              >
                Save & Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
