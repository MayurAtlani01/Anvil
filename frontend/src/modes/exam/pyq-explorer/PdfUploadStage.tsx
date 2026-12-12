import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  History,
  Loader2,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  PyqExamType,
  PyqPaperDocument,
  PyqPaperMetadata,
  PyqPatternReportMeta,
  SyllabusSubject,
} from '@/types';
import { formatTimeAgo } from '@/utils/cn';
import { MAX_CLIENT_PDF_BYTES, MAX_TOTAL_BATCH_BYTES } from './pdfClientExtractor';

export interface StagedPdfEntry {
  doc: PyqPaperDocument;
  file?: File;
}

interface PdfUploadStageProps {
  stagedFiles: StagedPdfEntry[];
  syllabusSubjects: SyllabusSubject[];
  reportHistory: PyqPatternReportMeta[];
  isProcessing: boolean;
  progressMessage: string;
  batchError: string | null;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onAddFiles: (files: File[]) => void;
  onUpdateMetadata: (docId: string, patch: Partial<PyqPaperMetadata>) => void;
  onRemoveFile: (docId: string) => void;
  onRetryFile: (docId: string) => void;
  onStartAnalysis: () => void;
  onCancelAnalysis: () => void;
  onOpenSavedReport: (reportId: string) => void;
  onDeleteSavedReport: (reportId: string) => void;
  onClearAllReports: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const PdfUploadStage: React.FC<PdfUploadStageProps> = ({
  stagedFiles,
  syllabusSubjects,
  reportHistory,
  isProcessing,
  progressMessage,
  batchError,
  isDark,
  accentColor,
  contrastText,
  onAddFiles,
  onUpdateMetadata,
  onRemoveFile,
  onRetryFile,
  onStartAnalysis,
  onCancelAnalysis,
  onOpenSavedReport,
  onDeleteSavedReport,
  onClearAllReports,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [expandedMetaIds, setExpandedMetaIds] = useState<Set<string>>(new Set());

  const totalBytes = stagedFiles.reduce((sum, item) => sum + item.doc.fileSizeBytes, 0);

  const toggleMetaExpand = (id: string) => {
    setExpandedMetaIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const inputClass = `w-full px-2 py-1.5 rounded-md text-[11px] border focus:outline-none ${
    isDark
      ? 'bg-[#0D0F10] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
      : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
  }`;

  return (
    <div className="space-y-3">
      {/* Intro Banner */}
      <div
        className={`p-3 rounded-xl border space-y-1 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
          Upload Multiple Question Papers (PDF)
        </div>
        <p className={`text-[10px] leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
          Drop multiple past exam PDFs together (e.g. 2022–2025). ANVIL extracts text per page,
          detects questions, marks, command words, topic frequency, and repeated concepts.
        </p>
      </div>

      {/* Drag & Drop Upload Box */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isProcessing) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (isProcessing) return;
          const dropped = Array.from(e.dataTransfer.files || []);
          if (dropped.length > 0) onAddFiles(dropped);
        }}
        style={
          isDragging
            ? { borderColor: accentColor, backgroundColor: `${accentColor}10` }
            : undefined
        }
        className={`p-4 rounded-xl border border-dashed text-center space-y-2 transition-colors ${
          isDark
            ? 'border-[#2E3238] bg-[#111315]/60 hover:border-[#40454C]'
            : 'border-[#D1D5DB] bg-[#F9FAFB] hover:border-[#9CA3AF]'
        }`}
      >
        <div
          className="w-9 h-9 rounded-xl mx-auto flex items-center justify-center border"
          style={{
            backgroundColor: `${accentColor}18`,
            borderColor: `${accentColor}35`,
            color: accentColor,
          }}
        >
          <Upload className="w-4 h-4" />
        </div>

        <div className={`text-xs font-semibold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
          Drag & drop PDF question papers here
        </div>
        <div className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
          PDF only • Max {formatBytes(MAX_CLIENT_PDF_BYTES)}/file • {formatBytes(MAX_TOTAL_BATCH_BYTES)} batch limit • Up to 80 pages/PDF
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            const list = Array.from(e.target.files || []);
            if (list.length > 0) onAddFiles(list);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          disabled={isProcessing}
          onClick={() => fileInputRef.current?.click()}
          style={{
            backgroundColor: `${accentColor}18`,
            borderColor: `${accentColor}45`,
            color: accentColor,
          }}
          className="px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-50"
        >
          Select PDF Files
        </button>
      </div>

      {/* Batch Validation / Processing Error */}
      {batchError && (
        <div className="p-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-400 text-[11px] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{batchError}</span>
        </div>
      )}

      {/* Staged Documents Queue */}
      {stagedFiles.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[10px]">
            <span className={`font-bold uppercase ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
              Selected Papers ({stagedFiles.length}) • {formatBytes(totalBytes)}
            </span>
          </div>

          <div className="space-y-2">
            {stagedFiles.map(({ doc }) => {
              const isExpanded = expandedMetaIds.has(doc.id);
              const isFailed =
                doc.status === 'error' || doc.status === 'scanned' || doc.status === 'encrypted';

              return (
                <div
                  key={doc.id}
                  className={`p-2.5 rounded-xl border space-y-2 ${
                    isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <FileText className="w-4 h-4 shrink-0 mt-0.5" style={{ color: accentColor }} />
                      <div className="min-w-0">
                        <div className={`text-[11px] font-bold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                          {doc.filename}
                        </div>
                        <div className={`text-[10px] flex items-center gap-1.5 flex-wrap ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                          <span>{formatBytes(doc.fileSizeBytes)}</span>
                          {doc.pageCount > 0 && <span>• {doc.pageCount} pages</span>}
                          <span>• {doc.metadata.examYear ?? 'Year unknown'}</span>
                          {doc.metadata.subjectName && <span>• {doc.metadata.subjectName}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {doc.status === 'extracting' && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: accentColor }} />
                      )}
                      {doc.status === 'extracted' && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      {isFailed && (
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => onRetryFile(doc.id)}
                          title="Retry document extraction"
                          className="p-1 rounded text-amber-400 hover:bg-amber-500/10 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleMetaExpand(doc.id)}
                        title="Edit paper metadata"
                        className={`p-1 rounded cursor-pointer ${
                          isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
                        }`}
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => onRemoveFile(doc.id)}
                        title="Remove file"
                        className="p-1 rounded text-[#73767C] hover:text-rose-400 cursor-pointer disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Per-file status / warning message */}
                  {doc.errorMessage && (
                    <div className="p-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 text-[10px] leading-relaxed">
                      {doc.errorMessage}
                    </div>
                  )}

                  {/* Per-Paper Editable Metadata */}
                  {isExpanded && (
                    <div className={`pt-2 border-t grid grid-cols-2 gap-2 ${isDark ? 'border-[#202327]' : 'border-[#E5E7EB]'}`}>
                      <div>
                        <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                          Syllabus Subject
                        </label>
                        {syllabusSubjects.length > 0 ? (
                          <select
                            value={doc.metadata.subjectId || ''}
                            onChange={(e) => {
                              const sub = syllabusSubjects.find((s) => s.id === e.target.value);
                              onUpdateMetadata(doc.id, {
                                subjectId: sub?.id,
                                subjectName: sub?.name || doc.metadata.subjectName,
                              });
                            }}
                            className={inputClass}
                          >
                            <option value="">Custom / Standalone</option>
                            {syllabusSubjects.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={doc.metadata.subjectName}
                            onChange={(e) => onUpdateMetadata(doc.id, { subjectName: e.target.value })}
                            placeholder="e.g. Algorithms"
                            className={inputClass}
                          />
                        )}
                      </div>

                      <div>
                        <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                          Exam Year
                        </label>
                        <input
                          type="number"
                          min={1950}
                          max={2100}
                          value={doc.metadata.examYear ?? ''}
                          onChange={(e) =>
                            onUpdateMetadata(doc.id, {
                              examYear: e.target.value ? Number(e.target.value) : undefined,
                            })
                          }
                          placeholder="Unknown"
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                          University / Board
                        </label>
                        <input
                          type="text"
                          value={doc.metadata.university}
                          onChange={(e) => onUpdateMetadata(doc.id, { university: e.target.value })}
                          placeholder="Optional"
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                          Branch / Course
                        </label>
                        <input
                          type="text"
                          value={doc.metadata.branch}
                          onChange={(e) => onUpdateMetadata(doc.id, { branch: e.target.value })}
                          placeholder="e.g. B.Tech CSE"
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                          Semester
                        </label>
                        <input
                          type="text"
                          value={doc.metadata.semester}
                          onChange={(e) => onUpdateMetadata(doc.id, { semester: e.target.value })}
                          placeholder="e.g. Sem 4"
                          className={inputClass}
                        />
                      </div>

                      <div>
                        <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                          Exam Type
                        </label>
                        <select
                          value={doc.metadata.examType}
                          onChange={(e) =>
                            onUpdateMetadata(doc.id, { examType: e.target.value as PyqExamType })
                          }
                          className={inputClass}
                        >
                          <option value="Regular">Regular</option>
                          <option value="Supplementary">Supplementary</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>

                      <div className="col-span-2">
                        <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                          Paper Code
                        </label>
                        <input
                          type="text"
                          value={doc.metadata.paperCode}
                          onChange={(e) => onUpdateMetadata(doc.id, { paperCode: e.target.value })}
                          placeholder="e.g. CS-301"
                          className={inputClass}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Processing Progress & Primary CTA */}
          {isProcessing ? (
            <div
              className={`p-3 rounded-xl border space-y-2 ${
                isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold" style={{ color: accentColor }}>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{progressMessage || 'Processing uploaded PDFs...'}</span>
                </span>
                <button
                  type="button"
                  onClick={onCancelAnalysis}
                  className="text-[10px] font-bold text-rose-400 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={onStartAnalysis}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Start Pattern Analysis ({stagedFiles.length} PDF{stagedFiles.length === 1 ? '' : 's'})</span>
            </button>
          )}
        </div>
      )}

      {/* Cached Analysis History */}
      {reportHistory.length > 0 && (
        <div
          className={`p-3 rounded-xl border space-y-2 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
              <History className="w-3.5 h-3.5" style={{ color: accentColor }} />
              <span>Saved PYQ Pattern Reports ({reportHistory.length})</span>
            </span>
            <button
              type="button"
              onClick={onClearAllReports}
              className="text-[10px] text-[#73767C] hover:text-rose-400 cursor-pointer"
            >
              Clear All
            </button>
          </div>

          <div className="space-y-1.5">
            {reportHistory.map((item) => (
              <div
                key={item.id}
                className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                  isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onOpenSavedReport(item.id)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className={`text-[11px] font-bold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                    {item.title}
                  </div>
                  <div className={`text-[9px] flex items-center gap-1.5 ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                    <Clock className="w-2.5 h-2.5" />
                    <span>{formatTimeAgo(item.updatedAt)}</span>
                    <span>• {item.papersCount} papers</span>
                    <span>• {item.questionsCount} Qs</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteSavedReport(item.id)}
                  title="Delete report"
                  className="p-1 text-[#73767C] hover:text-rose-400 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
