import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { resumeATSService } from '@/services';
import { RESUME_ATS_REPORT_FILENAME } from '@/services/api/resumeATS';
import { useResumeATSStore } from '@/store/useResumeATSStore';
import { useThemeStore } from '@/store/useThemeStore';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_TARGET_ROLE_CHARS = 200;
const MAX_JOB_DESCRIPTION_CHARS = 10_000;
const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt'] as const;

function getContrastTextColor(hex: string): string {
  try {
    const cleanHex = hex.replace('#', '');
    const r = parseInt(cleanHex.substring(0, 2), 16) || 0;
    const g = parseInt(cleanHex.substring(2, 4), 16) || 0;
    const b = parseInt(cleanHex.substring(4, 6), 16) || 0;
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq >= 160 ? '#0D0F10' : '#FFFFFF';
  } catch {
    return '#FFFFFF';
  }
}

function getFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validateSelectedFile(file: File): string | null {
  const ext = getFileExtension(file.name);
  if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
    return 'Unsupported file format. Please upload a PDF, DOCX, or TXT file.';
  }
  if (file.size <= 0) {
    return 'The selected file is empty. Please choose a valid resume file.';
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return 'File exceeds the 5 MB size limit. Please upload a smaller PDF, DOCX, or TXT file.';
  }
  return null;
}

export const ResumeATSPanel: React.FC = () => {
  const { theme, accentColor } = useThemeStore();
  const isDark = theme === 'dark';
  const contrastText = getContrastTextColor(accentColor);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [targetRole, setTargetRole] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    analysisResult,
    reportDownloaded,
    reportError,
    setAnalysisResult,
    setReportDownloaded,
    setReportError,
    clearAnalysis,
  } = useResumeATSStore();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;

    const validationError = validateSelectedFile(file);
    if (validationError) {
      setSelectedFile(null);
      setErrorMessage(validationError);
      return;
    }

    setSelectedFile(file);
    setErrorMessage(null);
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setErrorMessage(null);
  };

  const handleReset = () => {
    clearAnalysis();
    setSelectedFile(null);
    setTargetRole('');
    setJobDescription('');
    setErrorMessage(null);
  };

  const handleDownloadReport = async () => {
    if (!analysisResult || isDownloadingReport) return;

    setIsDownloadingReport(true);
    setReportError(null);
    setReportDownloaded(false);

    let objectUrl: string | null = null;
    let anchor: HTMLAnchorElement | null = null;
    let scheduledCleanup = false;

    try {
      const pdfBlob = await resumeATSService.generateResumeATSReport(analysisResult);
      if (!pdfBlob || pdfBlob.size <= 0) {
        throw new Error('Generated PDF report is empty.');
      }

      objectUrl = URL.createObjectURL(pdfBlob);
      anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = RESUME_ATS_REPORT_FILENAME;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();

      const activeAnchor = anchor;
      const activeUrl = objectUrl;
      scheduledCleanup = true;
      window.setTimeout(() => {
        activeAnchor.remove();
        URL.revokeObjectURL(activeUrl);
      }, 1000);

      setReportDownloaded(true);
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Unable to download the PDF report. Please try again.';
      setReportError(message);
    } finally {
      if (!scheduledCleanup) {
        if (anchor) anchor.remove();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
      setIsDownloadingReport(false);
    }
  };

  const handleAnalyze = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isAnalyzing) return;

    if (!selectedFile) {
      setErrorMessage('Please select a PDF, DOCX, or TXT resume file.');
      return;
    }

    const fileError = validateSelectedFile(selectedFile);
    if (fileError) {
      setErrorMessage(fileError);
      return;
    }

    const trimmedRole = targetRole.trim();
    if (!trimmedRole) {
      setErrorMessage('Please enter a target role.');
      return;
    }
    if (trimmedRole.length > MAX_TARGET_ROLE_CHARS) {
      setErrorMessage(`Target role must be ${MAX_TARGET_ROLE_CHARS} characters or fewer.`);
      return;
    }

    const trimmedJd = jobDescription.trim();
    if (trimmedJd.length > MAX_JOB_DESCRIPTION_CHARS) {
      setErrorMessage(
        `Job description must be ${MAX_JOB_DESCRIPTION_CHARS.toLocaleString()} characters or fewer.`
      );
      return;
    }

    setIsAnalyzing(true);
    setErrorMessage(null);

    try {
      const response = await resumeATSService.analyzeResumeATS(
        selectedFile,
        trimmedRole,
        trimmedJd || undefined
      );
      setAnalysisResult(response);
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Resume analysis failed. Please try again.';
      setErrorMessage(message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  if (analysisResult) {
    const assessmentLabel =
      analysisResult.roleAssessment.assessmentType === 'job_match'
        ? 'Job Match'
        : 'Role Readiness';

    return (
      <div className="space-y-3 overflow-y-auto flex-1">
        <div
          className={`p-3.5 rounded-xl border space-y-3 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded font-semibold uppercase tracking-wide bg-[#12241C] text-[#34D399] border border-[#34D399]/30">
              <CheckCircle2 className="w-3 h-3" />
              Analysis Completed
            </span>
            <span
              className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
                isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                  : 'bg-white border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              {assessmentLabel}
            </span>
          </div>

          <div
            className={`p-3 rounded-lg border flex items-baseline justify-between gap-2 ${
              isDark ? 'bg-[#17191C] border-[#202327]' : 'bg-white border-[#E5E7EB]'
            }`}
          >
            <div>
              <div
                className={`text-[10px] font-semibold uppercase tracking-wider ${
                  isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'
                }`}
              >
                Overall Score
              </div>
              <div
                className={`text-xs font-semibold mt-0.5 ${
                  isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
                }`}
              >
                {analysisResult.roleAssessment.targetRole}
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="text-xl font-extrabold tabular-nums" style={{ color: accentColor }}>
                {analysisResult.roleAssessment.overallScore}
              </span>
              <span
                className={`text-xs font-medium ml-0.5 ${
                  isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'
                }`}
              >
                / 100
              </span>
            </div>
          </div>

          <dl className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <dt className={isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}>File</dt>
              <dd
                className={`font-medium truncate max-w-[200px] ${
                  isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
                }`}
                title={analysisResult.document.fileName}
              >
                {analysisResult.document.fileName}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className={isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}>Target Role</dt>
              <dd
                className={`font-medium truncate max-w-[200px] ${
                  isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
                }`}
                title={analysisResult.roleAssessment.targetRole}
              >
                {analysisResult.roleAssessment.targetRole}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className={isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}>Assessment</dt>
              <dd className={`font-medium ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                {assessmentLabel}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            disabled={isDownloadingReport}
            onClick={handleDownloadReport}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="w-full py-2 px-3 rounded-lg text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isDownloadingReport ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating PDF Report...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>Download Detailed PDF Report</span>
              </>
            )}
          </button>

          {reportDownloaded && (
            <div
              role="status"
              className="p-2 rounded-lg border text-[11px] flex items-center gap-1.5 bg-[#12241C] border-[#34D399]/30 text-[#34D399]"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>PDF report downloaded ({RESUME_ATS_REPORT_FILENAME}).</span>
            </div>
          )}

          {reportError && (
            <div
              role="alert"
              className={`p-2 rounded-lg border text-[11px] flex items-start gap-2 ${
                isDark
                  ? 'bg-[#2A1614] border-[#F87171]/30 text-[#FCA5A5]'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
              <span className="leading-snug">{reportError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={isDownloadingReport}
            onClick={handleReset}
            className={`w-full py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
              isDark
                ? 'bg-[#17191C] hover:bg-[#1D2024] border-[#292C30] text-[#F5F5F4]'
                : 'bg-white hover:bg-[#F3F4F6] border-[#D1D5DB] text-[#111827]'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Analyze Another Resume</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleAnalyze} noValidate className="space-y-3 overflow-y-auto flex-1">
      <div className="space-y-0.5">
        <h3 className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
          Resume ATS
        </h3>
        <p className={`text-[11px] leading-snug ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
          Upload a PDF, DOCX, or TXT resume (max 5 MB) for role-based ATS analysis.
        </p>
      </div>

      {/* File Selection */}
      <div className="space-y-1.5">
        <label
          htmlFor="resume-ats-file-input"
          className={`block text-[11px] font-semibold ${
            isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
          }`}
        >
          Resume File <span className="text-rose-500">*</span>
        </label>

        <input
          ref={fileInputRef}
          id="resume-ats-file-input"
          type="file"
          accept=".pdf,.docx,.txt"
          disabled={isAnalyzing}
          onChange={handleFileChange}
          className="sr-only"
        />

        {selectedFile ? (
          <div
            className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
              isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
              <div className="min-w-0">
                <div
                  className={`text-xs font-medium truncate ${
                    isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
                  }`}
                  title={selectedFile.name}
                >
                  {selectedFile.name}
                </div>
                <div className={`text-[10px] ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                  {getFileExtension(selectedFile.name).replace('.', '').toUpperCase()} •{' '}
                  {formatFileSize(selectedFile.size)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => fileInputRef.current?.click()}
                className={`px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer disabled:opacity-50 ${
                  isDark
                    ? 'bg-[#17191C] hover:bg-[#1D2024] border-[#292C30] text-[#F5F5F4]'
                    : 'bg-white hover:bg-[#F3F4F6] border-[#D1D5DB] text-[#111827]'
                }`}
              >
                Change
              </button>
              <button
                type="button"
                aria-label="Remove selected resume file"
                disabled={isAnalyzing}
                onClick={handleClearFile}
                className={`p-1 rounded cursor-pointer disabled:opacity-50 ${
                  isDark
                    ? 'text-[#A7A9AD] hover:text-[#F5F5F4] hover:bg-[#17191C]'
                    : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]'
                }`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => fileInputRef.current?.click()}
            className={`w-full p-3.5 rounded-xl border border-dashed text-center space-y-1 cursor-pointer transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6845] ${
              isDark
                ? 'border-[#292C30] bg-[#111315]/70 hover:border-[#383C42] hover:bg-[#111315]'
                : 'border-[#D1D5DB] bg-[#F9FAFB] hover:border-[#9CA3AF] hover:bg-[#F3F4F6]'
            }`}
          >
            <Upload
              className={`w-4 h-4 mx-auto ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}
            />
            <div className={`text-xs font-semibold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
              Choose Resume File
            </div>
            <div className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
              PDF, DOCX, or TXT • Max 5 MB
            </div>
          </button>
        )}
      </div>

      {/* Target Role (Required) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label
            htmlFor="resume-ats-target-role"
            className={`text-[11px] font-semibold ${
              isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
            }`}
          >
            Target Role <span className="text-rose-500">*</span>
          </label>
          <span className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
            {targetRole.length}/{MAX_TARGET_ROLE_CHARS}
          </span>
        </div>
        <input
          id="resume-ats-target-role"
          type="text"
          required
          maxLength={MAX_TARGET_ROLE_CHARS}
          disabled={isAnalyzing}
          value={targetRole}
          onChange={(e) => {
            setTargetRole(e.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder="e.g. Backend Software Engineer"
          className={`w-full px-2.5 py-2 rounded-lg border text-xs focus:outline-none focus:ring-1 focus:ring-[#FF6845] disabled:opacity-60 ${
            isDark
              ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
              : 'bg-white border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
          }`}
        />
      </div>

      {/* Job Description (Optional) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label
            htmlFor="resume-ats-job-description"
            className={`text-[11px] font-semibold ${
              isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
            }`}
          >
            Job Description <span className={isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}>(Optional)</span>
          </label>
          <span className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
            {jobDescription.length.toLocaleString()}/{MAX_JOB_DESCRIPTION_CHARS.toLocaleString()}
          </span>
        </div>
        <textarea
          id="resume-ats-job-description"
          rows={3}
          maxLength={MAX_JOB_DESCRIPTION_CHARS}
          disabled={isAnalyzing}
          value={jobDescription}
          onChange={(e) => {
            setJobDescription(e.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder="Paste a job description to score job-specific skill coverage, or leave blank for general role readiness."
          className={`w-full px-2.5 py-2 rounded-lg border text-xs resize-y focus:outline-none focus:ring-1 focus:ring-[#FF6845] disabled:opacity-60 ${
            isDark
              ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
              : 'bg-white border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
          }`}
        />
      </div>

      {/* Error State */}
      {errorMessage && (
        <div
          role="alert"
          className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
            isDark
              ? 'bg-[#2A1614] border-[#F87171]/30 text-[#FCA5A5]'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
          <span className="leading-snug">{errorMessage}</span>
        </div>
      )}

      {/* Submit */}
      <button
        type="submit"
        disabled={isAnalyzing}
        style={{ backgroundColor: accentColor, color: contrastText }}
        className="w-full py-2 px-3 rounded-lg text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isAnalyzing ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Analyzing Resume...</span>
          </>
        ) : (
          <span>Analyze Resume</span>
        )}
      </button>
    </form>
  );
};
