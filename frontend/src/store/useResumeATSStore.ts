import { create } from 'zustand';
import { ResumeAnalysisResponse } from '@/types/resumeATS';

interface ResumeATSState {
  // Volatile in-memory canonical analysis retained across Interview tab switches; never persisted.
  analysisResult: ResumeAnalysisResponse | null;
  reportDownloaded: boolean;
  reportError: string | null;
  setAnalysisResult: (result: ResumeAnalysisResponse) => void;
  setReportDownloaded: (downloaded: boolean) => void;
  setReportError: (error: string | null) => void;
  clearAnalysis: () => void;
}

export const useResumeATSStore = create<ResumeATSState>((set) => ({
  analysisResult: null,
  reportDownloaded: false,
  reportError: null,

  setAnalysisResult: (analysisResult) =>
    set({
      analysisResult,
      reportDownloaded: false,
      reportError: null,
    }),

  setReportDownloaded: (reportDownloaded) =>
    set({
      reportDownloaded,
      ...(reportDownloaded ? { reportError: null } : {}),
    }),

  setReportError: (reportError) =>
    set({
      reportError,
      ...(reportError ? { reportDownloaded: false } : {}),
    }),

  clearAnalysis: () =>
    set({
      analysisResult: null,
      reportDownloaded: false,
      reportError: null,
    }),
}));
