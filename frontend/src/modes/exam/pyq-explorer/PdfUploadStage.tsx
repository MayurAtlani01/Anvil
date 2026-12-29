import React, { useRef, useState } from 'react';
import { Check, FileText, Loader2, Pencil, RefreshCw, Trash2, Upload } from 'lucide-react';
import { Facts, RowMenu } from '@/panel/list';
import { Button, Card, fieldClass, labelClass } from '@/panel/ui';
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

  const toggleMetaExpand = (id: string) => {
    setExpandedMetaIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-3">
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
        className={`rounded-xl border-2 border-dashed bg-card px-5 py-7 text-center transition-colors ${
          isDragging ? 'border-accent' : 'border-line'
        }`}
      >
        <p className="text-lg font-extrabold tracking-tight">Drop old papers here</p>
        <p className="mt-1 mb-4 text-sm text-soft">
          PDFs up to {formatBytes(MAX_CLIENT_PDF_BYTES)} each, {formatBytes(MAX_TOTAL_BATCH_BYTES)} together
        </p>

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
        <Button
          kind={stagedFiles.length === 0 ? 'main' : 'plain'}
          icon={Upload}
          disabled={isProcessing}
          onClick={() => fileInputRef.current?.click()}
        >
          Choose PDFs
        </Button>
      </div>

      {batchError && (
        <p role="alert" className="text-sm text-rose-500">
          {batchError}
        </p>
      )}

      {stagedFiles.length > 0 && (
        <div className="space-y-3">
          <div className="space-y-2">
            {stagedFiles.map(({ doc }) => {
              const isExpanded = expandedMetaIds.has(doc.id);
              const isFailed =
                doc.status === 'error' || doc.status === 'scanned' || doc.status === 'encrypted';

              return (
                <Card key={doc.id} className="p-3">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0">
                      {doc.status === 'extracting' ? (
                        <Loader2 className="w-5 h-5 animate-spin text-accent" aria-label="Reading" />
                      ) : doc.status === 'extracted' ? (
                        <Check className="w-5 h-5 text-emerald-500" aria-label="Read" />
                      ) : (
                        <FileText className="w-5 h-5 text-accent" />
                      )}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold truncate">{doc.filename}</p>
                      <Facts
                        items={[
                          doc.metadata.examYear,
                          doc.metadata.subjectName,
                          doc.pageCount > 0 && `${doc.pageCount} pages`,
                          formatBytes(doc.fileSizeBytes),
                        ]}
                      />
                      {doc.errorMessage && <p className="mt-1 text-sm text-rose-500">{doc.errorMessage}</p>}
                    </div>
                    <RowMenu
                      label={`Options for ${doc.filename}`}
                      className="-mr-1 -mt-1"
                      items={[
                        isFailed &&
                          !isProcessing && {
                            icon: RefreshCw,
                            label: 'Try again',
                            onClick: () => onRetryFile(doc.id),
                          },
                        {
                          icon: Pencil,
                          label: isExpanded ? 'Hide details' : 'Edit details',
                          onClick: () => toggleMetaExpand(doc.id),
                        },
                        !isProcessing && {
                          icon: Trash2,
                          label: 'Remove',
                          onClick: () => onRemoveFile(doc.id),
                          danger: true,
                        },
                      ]}
                    />
                  </div>

                  {/* Per-Paper Editable Metadata */}
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-line grid grid-cols-2 gap-3">
                      <div>
                        <label className={labelClass}>Subject</label>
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
                            className={fieldClass}
                          >
                            <option value="">None</option>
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
                            className={fieldClass}
                          />
                        )}
                      </div>

                      <label className={labelClass}>
                        Year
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
                          className={fieldClass}
                        />
                      </label>

                      <label className={labelClass}>
                        University
                        <input
                          type="text"
                          value={doc.metadata.university}
                          onChange={(e) => onUpdateMetadata(doc.id, { university: e.target.value })}
                          placeholder="Optional"
                          className={fieldClass}
                        />
                      </label>

                      <label className={labelClass}>
                        Branch
                        <input
                          type="text"
                          value={doc.metadata.branch}
                          onChange={(e) => onUpdateMetadata(doc.id, { branch: e.target.value })}
                          placeholder="e.g. B.Tech CSE"
                          className={fieldClass}
                        />
                      </label>

                      <label className={labelClass}>
                        Semester
                        <input
                          type="text"
                          value={doc.metadata.semester}
                          onChange={(e) => onUpdateMetadata(doc.id, { semester: e.target.value })}
                          placeholder="e.g. Sem 4"
                          className={fieldClass}
                        />
                      </label>

                      <label className={labelClass}>
                        Type
                        <select
                          value={doc.metadata.examType}
                          onChange={(e) =>
                            onUpdateMetadata(doc.id, { examType: e.target.value as PyqExamType })
                          }
                          className={fieldClass}
                        >
                          <option value="Regular">Regular</option>
                          <option value="Supplementary">Supplementary</option>
                          <option value="Other">Other</option>
                        </select>
                      </label>

                      <div className="col-span-2">
                        <label className={labelClass}>Paper code</label>
                        <input
                          type="text"
                          value={doc.metadata.paperCode}
                          onChange={(e) => onUpdateMetadata(doc.id, { paperCode: e.target.value })}
                          placeholder="e.g. CS-301"
                          className={fieldClass}
                        />
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>

          {isProcessing ? (
            <div className="flex items-center gap-3 h-12">
              <Loader2 className="w-5 h-5 animate-spin text-accent shrink-0" />
              <span className="flex-1 min-w-0 text-sm font-bold" role="status">
                {progressMessage || 'Reading your papers…'}
              </span>
              <Button className="h-9" onClick={onCancelAnalysis}>
                Stop
              </Button>
            </div>
          ) : (
            <Button kind="main" wide onClick={onStartAnalysis}>
              Find Repeats
            </Button>
          )}
        </div>
      )}

      {reportHistory.length > 0 && (
        <section className="pt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold tracking-tight">Saved reports</h2>
            <button
              type="button"
              onClick={onClearAllReports}
              className="text-sm font-bold text-faint hover:text-rose-500"
            >
              Clear
            </button>
          </div>
          <ul className="mt-1 divide-y divide-line">
            {reportHistory.map((item) => (
              <li key={item.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onOpenSavedReport(item.id)}
                  className="flex-1 min-w-0 py-3 text-left"
                >
                  <span className="block text-sm font-bold truncate">{item.title}</span>
                  <Facts items={[`${item.questionsCount} questions`, formatTimeAgo(item.updatedAt)]} />
                </button>
                <RowMenu
                  label={`Options for ${item.title}`}
                  items={[
                    {
                      icon: Trash2,
                      label: 'Delete',
                      onClick: () => onDeleteSavedReport(item.id),
                      danger: true,
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
