import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Printer,
  XCircle,
} from 'lucide-react';
import {
  ExamBankQuestion,
  PyqConfidence,
  PyqExtractedQuestion,
  PyqPatternReport,
  PyqQuestionType,
} from '@/types';
import { buildPrintablePyqReportHtml, buildPyqCsvExport } from './patternEngine';

interface PatternReportViewProps {
  report: PyqPatternReport;
  existingQuestionBank: ExamBankQuestion[];
  searchQuery: string;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onEditReview: () => void;
  onNewAnalysis: () => void;
  onSaveToQuestionBank: (selected: PyqExtractedQuestion[]) => Promise<{ saved: number; skippedDuplicates: number }>;
  onUpdateGroupStatus: (groupId: string, status: 'confirmed' | 'rejected') => void;
}

type ReportSubTab = 'overview' | 'repeats' | 'coverage' | 'questions';

export const PatternReportView: React.FC<PatternReportViewProps> = ({
  report,
  existingQuestionBank,
  searchQuery,
  isDark,
  accentColor,
  contrastText,
  onEditReview,
  onNewAnalysis,
  onSaveToQuestionBank,
  onUpdateGroupStatus,
}) => {
  const [subTab, setSubTab] = useState<ReportSubTab>('overview');
  const [topicDrill, setTopicDrill] = useState<string | null>(null);
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<PyqQuestionType | 'all'>('all');
  const [marksFilter, setMarksFilter] = useState<'all' | 'has_marks' | 'short' | 'long'>('all');
  const [confFilter, setConfFilter] = useState<'all' | PyqConfidence>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const activeQuestions = useMemo(
    () => report.questions.filter((q) => !q.removed),
    [report.questions]
  );

  const chapterOptions = useMemo(() => {
    const map = new Map<string, string>();
    activeQuestions.forEach((q) => {
      if (q.chapterId && q.chapterTitle) map.set(q.chapterId, q.chapterTitle);
    });
    return Array.from(map.entries());
  }, [activeQuestions]);

  const savedBankNorms = useMemo(
    () =>
      new Set(
        existingQuestionBank.map((b) =>
          b.questionText.toLowerCase().replace(/\s+/g, ' ').trim()
        )
      ),
    [existingQuestionBank]
  );

  const filteredQuestions = useMemo(() => {
    const sq = searchQuery.toLowerCase().trim();
    return activeQuestions.filter((q) => {
      if (topicDrill && q.topic.toLowerCase() !== topicDrill.toLowerCase()) return false;
      if (yearFilter !== 'all') {
        if (yearFilter === 'unknown' && q.examYear) return false;
        if (yearFilter !== 'unknown' && String(q.examYear) !== yearFilter) return false;
      }
      if (chapterFilter !== 'all' && q.chapterId !== chapterFilter) return false;
      if (typeFilter !== 'all' && q.questionType !== typeFilter) return false;
      if (marksFilter === 'has_marks' && !(typeof q.marks === 'number' && q.marks > 0)) return false;
      if (marksFilter === 'short' && !(typeof q.marks === 'number' && q.marks <= 4)) return false;
      if (marksFilter === 'long' && !(typeof q.marks === 'number' && q.marks >= 5)) return false;
      if (confFilter !== 'all' && q.extractionConfidence !== confFilter) return false;
      if (sq) {
        return (
          q.originalText.toLowerCase().includes(sq) ||
          q.normalisedText.toLowerCase().includes(sq) ||
          q.topic.toLowerCase().includes(sq) ||
          q.sourceFilename.toLowerCase().includes(sq) ||
          (q.commandWord || '').toLowerCase().includes(sq)
        );
      }
      return true;
    });
  }, [
    activeQuestions,
    topicDrill,
    yearFilter,
    chapterFilter,
    typeFilter,
    marksFilter,
    confFilter,
    searchQuery,
  ]);

  const handleExportCsv = () => {
    const csv = buildPyqCsvExport(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.subjectName.replace(/[^a-z0-9]/gi, '_') || 'pyq'}_pattern_report.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrintReport = () => {
    const html = buildPrintablePyqReportHtml(report);
    const win = window.open('', '_blank', 'width=900,height=700');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 250);
    } else {
      // Fallback HTML download if popups are blocked
      const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.subjectName.replace(/[^a-z0-9]/gi, '_') || 'pyq'}_report.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const handleSaveSelected = async () => {
    const chosen = activeQuestions.filter((q) => selectedIds.has(q.id));
    if (chosen.length === 0) return;
    const res = await onSaveToQuestionBank(chosen);
    setSelectedIds(new Set());
    setSaveFeedback(
      `Saved ${res.saved} question(s) to Personal Question Bank${
        res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} duplicates skipped)` : ''
      }.`
    );
  };

  const maxTopicCount = Math.max(1, ...report.topicFrequencies.map((t) => t.questionCount));

  const selectClass = `px-2 py-1 rounded-lg text-[10px] font-semibold border focus:outline-none ${
    isDark ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
  }`;

  return (
    <div className="space-y-3">
      {/* Top Action Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={onNewAnalysis}
          className={`text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
            isDark ? 'text-[#A7A9AD] hover:text-[#F5F5F4]' : 'text-[#4B5563] hover:text-[#111827]'
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>New / Saved</span>
        </button>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={onEditReview}
            className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
              isDark ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
            }`}
          >
            <Edit3 className="w-3 h-3" />
            <span>Review ({report.summary.questionsNeedingReview})</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            title="Export extracted questions as CSV"
            className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
              isDark ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
            }`}
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={handlePrintReport}
            title="Open printable report"
            className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
              isDark ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
            }`}
          >
            <Printer className="w-3 h-3" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Honest AI Status Notice + Sample Coverage Disclaimer */}
      {report.aiNotice && (
        <div className="p-2 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-300 text-[10px] flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{report.aiNotice}</span>
        </div>
      )}

      {saveFeedback && (
        <div className="p-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-400 text-[10px] flex items-center justify-between gap-2">
          <span>{saveFeedback}</span>
          <button type="button" onClick={() => setSaveFeedback(null)} className="cursor-pointer font-bold">
            ×
          </button>
        </div>
      )}

      {/* Overall Summary Cards */}
      <div className="grid grid-cols-3 gap-1.5">
        <div className={`p-2 rounded-xl border text-center ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
          <div className="text-sm font-black font-mono" style={{ color: accentColor }}>
            {report.summary.papersProcessed}/{report.summary.papersUploaded}
          </div>
          <div className={`text-[9px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Papers Processed
          </div>
        </div>
        <div className={`p-2 rounded-xl border text-center ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
          <div className={`text-sm font-black font-mono ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {report.summary.totalExtractedQuestions}
          </div>
          <div className={`text-[9px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Questions ({report.summary.uniqueQuestions} unique)
          </div>
        </div>
        <div className={`p-2 rounded-xl border text-center ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
          <div className={`text-sm font-black font-mono ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {report.summary.topicsIdentified}
          </div>
          <div className={`text-[9px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Topics ({report.marksSummary.questionsWithMarks} w/ marks)
          </div>
        </div>
      </div>

      {/* Report View Switcher */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'overview', label: 'Charts & Trends' },
            { id: 'repeats', label: `Repeats (${report.similarityGroups.filter((g) => g.reviewStatus !== 'rejected').length})` },
            { id: 'coverage', label: 'Syllabus Coverage' },
            { id: 'questions', label: `Questions (${filteredQuestions.length})` },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              style={
                active
                  ? {
                      backgroundColor: `${accentColor}18`,
                      borderColor: `${accentColor}40`,
                      color: accentColor,
                    }
                  : undefined
              }
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap cursor-pointer ${
                active
                  ? ''
                  : isDark
                  ? 'bg-[#111315] border-[#292C30] text-[#A7A9AD]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW: TOPIC FREQUENCY + YEAR TRENDS + MARKS + COMMAND WORDS */}
      {subTab === 'overview' && (
        <div className="space-y-3">
          {/* Topic & Chapter Frequency Chart */}
          <div className={`p-3 rounded-xl border space-y-2 ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                Topic Frequency (Click topic to inspect questions)
              </span>
              <span className={`text-[9px] ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                Qs • Papers
              </span>
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
              {report.topicFrequencies.map((tf) => {
                const widthPct = Math.round((tf.questionCount / maxTopicCount) * 100);
                return (
                  <button
                    key={tf.topic}
                    type="button"
                    onClick={() => {
                      setTopicDrill(tf.topic);
                      setSubTab('questions');
                    }}
                    className="w-full text-left space-y-1 cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className={`font-semibold truncate group-hover:underline ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                        {tf.topic}
                      </span>
                      <span className={`font-mono shrink-0 ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                        {tf.questionCount} Qs • {tf.distinctPaperCount}p ({tf.paperFrequencyPct}%)
                      </span>
                    </div>
                    <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-[#1E2126]' : 'bg-[#E5E7EB]'}`}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${widthPct}%`, backgroundColor: accentColor }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Year-wise Trend Matrix */}
          {(report.yearTrends.years.length > 0 || report.yearTrends.hasUnknownYear) && (
            <div className={`p-3 rounded-xl border space-y-2 overflow-x-auto ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
              <div className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                Year-wise Topic Trends
              </div>
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className={isDark ? 'text-[#A7A9AD] border-b border-[#292C30]' : 'text-[#6B7280] border-b border-[#E5E7EB]'}>
                    <th className="text-left py-1 pr-2 font-semibold">Topic</th>
                    {report.yearTrends.years.map((y) => (
                      <th key={y} className="text-right py-1 px-1.5 font-mono">{y}</th>
                    ))}
                    {report.yearTrends.hasUnknownYear && <th className="text-right py-1 px-1.5 font-mono">Unk</th>}
                  </tr>
                </thead>
                <tbody>
                  {report.yearTrends.rows.slice(0, 10).map((row) => (
                    <tr key={row.topic} className={isDark ? 'border-b border-[#202327]' : 'border-b border-[#F3F4F6]'}>
                      <td className={`py-1 pr-2 truncate max-w-[140px] ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                        {row.topic}
                      </td>
                      {report.yearTrends.years.map((y) => (
                        <td key={y} className={`text-right py-1 px-1.5 font-mono ${row.yearCounts[String(y)] > 0 ? 'font-bold' : 'opacity-40'}`} style={row.yearCounts[String(y)] > 0 ? { color: accentColor } : undefined}>
                          {row.yearCounts[String(y)] || 0}
                        </td>
                      ))}
                      {report.yearTrends.hasUnknownYear && (
                        <td className="text-right py-1 px-1.5 font-mono opacity-75">
                          {row.yearCounts['Unknown'] || 0}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Question Types + Command Words + Explicit Marks */}
          <div className="grid grid-cols-2 gap-2">
            <div className={`p-2.5 rounded-xl border space-y-1.5 ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
              <div className={`text-[10px] font-bold uppercase ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Question Types
              </div>
              <div className="space-y-1 text-[10px]">
                {report.patternStats.questionTypes.slice(0, 6).map((qt) => (
                  <div key={qt.type} className="flex justify-between">
                    <span className={isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}>{qt.type}</span>
                    <span className="font-mono font-bold" style={{ color: accentColor }}>{qt.count}</span>
                  </div>
                ))}
                <div className={`pt-1 border-t text-[9px] flex justify-between ${isDark ? 'border-[#202327] text-[#73767C]' : 'border-[#E5E7EB] text-[#6B7280]'}`}>
                  <span>Multi-part Qs</span>
                  <span className="font-mono">{report.patternStats.multiPartCount}</span>
                </div>
              </div>
            </div>

            <div className={`p-2.5 rounded-xl border space-y-1.5 ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
              <div className={`text-[10px] font-bold uppercase ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Top Command Words
              </div>
              <div className="space-y-1 text-[10px]">
                {report.patternStats.commandWords.length === 0 ? (
                  <div className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>None detected</div>
                ) : (
                  report.patternStats.commandWords.slice(0, 6).map((cw) => (
                    <div key={cw.word} className="flex justify-between">
                      <span className={isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}>{cw.word}</span>
                      <span className="font-mono font-bold" style={{ color: accentColor }}>{cw.count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Marks Breakdown (only when explicit marks exist) */}
          <div className={`p-3 rounded-xl border space-y-2 ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                Explicit Marks Distribution
              </span>
              <span className="text-[10px] font-mono font-bold" style={{ color: accentColor }}>
                {report.marksSummary.totalObservedMarks} marks total
              </span>
            </div>
            {report.marksSummary.questionsWithMarks === 0 ? (
              <p className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                No explicit marks detected in these PDFs. Use Review to assign marks manually if known.
              </p>
            ) : (
              <div className="space-y-1.5 text-[10px]">
                <div className={`flex justify-between ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                  <span>Short (≤4m): {report.marksSummary.shortCount} Qs</span>
                  <span>Long (≥5m): {report.marksSummary.longCount} Qs</span>
                </div>
                {report.marksSummary.byTopic.slice(0, 5).map((mt) => (
                  <div key={mt.topic} className="flex justify-between">
                    <span className={`truncate pr-2 ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>{mt.topic}</span>
                    <span className="font-mono shrink-0">{mt.totalMarks} marks ({mt.count} Qs)</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className={`text-[9px] text-center ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
            Historical sample pattern analysis only — shows what appeared in uploaded papers, not a prediction or guarantee.
          </p>
        </div>
      )}

      {/* 2. REPEATED QUESTIONS & CONCEPT GROUPS */}
      {subTab === 'repeats' && (
        <div className="space-y-2">
          {report.similarityGroups.length === 0 ? (
            <div className={`p-4 rounded-xl border text-center text-[11px] ${isDark ? 'bg-[#111315] border-[#292C30] text-[#A7A9AD]' : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#6B7280]'}`}>
              No repeated questions or shared concept clusters detected in this batch.
            </div>
          ) : (
            report.similarityGroups.map((grp) => {
              const members = grp.questionIds
                .map((id) => activeQuestions.find((q) => q.id === id))
                .filter((q): q is PyqExtractedQuestion => Boolean(q));
              if (members.length < 2) return null;

              return (
                <div
                  key={grp.id}
                  className={`p-3 rounded-xl border space-y-2 ${
                    grp.reviewStatus === 'rejected' ? 'opacity-50' : ''
                  } ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#FFFFFF] border-[#E5E7EB]'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="text-[9px] px-1.5 py-0.5 rounded font-bold uppercase border"
                          style={{
                            backgroundColor: `${accentColor}16`,
                            borderColor: `${accentColor}35`,
                            color: accentColor,
                          }}
                        >
                          {grp.matchKind.replace('_', ' ')}
                        </span>
                        <span className={`text-[9px] ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                          {grp.source === 'ai' ? 'AI Suggested' : 'Deterministic'} • {grp.reviewStatus}
                        </span>
                      </div>
                      <h4 className={`text-xs font-bold mt-1 ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                        {grp.conceptLabel}
                      </h4>
                      <p className={`text-[10px] ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                        {grp.rationale}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateGroupStatus(grp.id, 'confirmed')}
                        title="Confirm group"
                        className="p-1 text-emerald-400 hover:bg-emerald-500/10 rounded cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateGroupStatus(grp.id, 'rejected')}
                        title="Reject group"
                        className="p-1 text-rose-400 hover:bg-rose-500/10 rounded cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {members.map((m) => (
                      <div
                        key={m.id}
                        className={`p-2 rounded-lg border text-[10px] space-y-0.5 ${
                          isDark ? 'bg-[#0D0F10] border-[#202327]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
                        }`}
                      >
                        <div className={`font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                          {m.sourceFilename} • p.{m.pageNumber} • {m.examYear ?? 'Unknown Year'}
                          {m.marks ? ` • ${m.marks}M` : ''}
                        </div>
                        <div className={isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}>{m.originalText}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 3. SYLLABUS COVERAGE */}
      {subTab === 'coverage' && (
        <div className="space-y-2.5">
          {!report.syllabusCoverage.hasSyllabus ? (
            <div className={`p-4 rounded-xl border text-center space-y-1.5 ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
              <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                No Syllabus Created Yet
              </div>
              <p className={`text-[10px] ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                Create subjects and chapters in Syllabus Tracker to map uploaded PYQ coverage against your syllabus.
              </p>
            </div>
          ) : (
            <>
              <div className={`p-3 rounded-xl border space-y-2 ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
                <div className="text-[11px] font-bold text-emerald-400">
                  Covered Syllabus Topics ({report.syllabusCoverage.coveredTopics.length})
                </div>
                {report.syllabusCoverage.coveredTopics.length === 0 ? (
                  <p className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                    No syllabus topics matched directly yet. Use Review to map chapters.
                  </p>
                ) : (
                  <div className="space-y-1 text-[10px]">
                    {report.syllabusCoverage.coveredTopics.map((ct) => (
                      <div key={`${ct.chapterId}_${ct.topicTitle}`} className="flex justify-between gap-2">
                        <span className={`truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                          {ct.chapterTitle} › {ct.topicTitle}
                        </span>
                        <span className="font-mono shrink-0" style={{ color: accentColor }}>
                          {ct.questionCount} Qs ({ct.distinctPaperCount}p)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={`p-3 rounded-xl border space-y-2 ${isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'}`}>
                <div className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                  Not Observed in Uploaded Sample ({report.syllabusCoverage.uncoveredTopics.length})
                </div>
                <p className={`text-[9px] ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                  Absence from these uploaded papers does not indicate low importance for future exams.
                </p>
                <div className="space-y-1 max-h-40 overflow-y-auto text-[10px]">
                  {report.syllabusCoverage.uncoveredTopics.map((ut) => (
                    <div key={`${ut.chapterId}_${ut.topicTitle}`} className={isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}>
                      • {ut.chapterTitle} › {ut.topicTitle}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 4. FILTERABLE QUESTIONS LIST & SELECTIVE QUESTION BANK IMPORT */}
      {subTab === 'questions' && (
        <div className="space-y-2.5">
          {topicDrill && (
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[10px]" style={{ borderColor: `${accentColor}40`, backgroundColor: `${accentColor}12` }}>
              <span style={{ color: accentColor }} className="font-bold truncate">
                Filtered by Topic: {topicDrill}
              </span>
              <button type="button" onClick={() => setTopicDrill(null)} className="font-bold underline cursor-pointer shrink-0">
                Clear
              </button>
            </div>
          )}

          {/* Filters Grid */}
          <div className="grid grid-cols-2 gap-1.5">
            <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} className={selectClass}>
              <option value="all">All Years</option>
              {report.yearTrends.years.map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
              {report.yearTrends.hasUnknownYear && <option value="unknown">Unknown Year</option>}
            </select>

            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as PyqQuestionType | 'all')} className={selectClass}>
              <option value="all">All Types</option>
              {report.patternStats.questionTypes.map((qt) => (
                <option key={qt.type} value={qt.type}>{qt.type}</option>
              ))}
            </select>

            <select value={chapterFilter} onChange={(e) => setChapterFilter(e.target.value)} className={selectClass}>
              <option value="all">All Chapters</option>
              {chapterOptions.map(([cid, title]) => (
                <option key={cid} value={cid}>{title}</option>
              ))}
            </select>

            <select value={marksFilter} onChange={(e) => setMarksFilter(e.target.value as any)} className={selectClass}>
              <option value="all">Any Marks</option>
              <option value="has_marks">Has Explicit Marks</option>
              <option value="short">Short (≤4m)</option>
              <option value="long">Long (≥5m)</option>
            </select>

            <select value={confFilter} onChange={(e) => setConfFilter(e.target.value as any)} className={`${selectClass} col-span-2`}>
              <option value="all">All Confidence Levels</option>
              <option value="high">High Extraction Confidence</option>
              <option value="medium">Medium Extraction Confidence</option>
              <option value="low">Low Extraction Confidence</option>
            </select>
          </div>

          {/* Selective Save Bar */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (selectedIds.size === filteredQuestions.length) {
                  setSelectedIds(new Set());
                } else {
                  setSelectedIds(new Set(filteredQuestions.map((q) => q.id)));
                }
              }}
              className="text-[10px] font-semibold underline cursor-pointer"
              style={{ color: accentColor }}
            >
              {selectedIds.size === filteredQuestions.length && filteredQuestions.length > 0
                ? 'Unselect All'
                : `Select All Filtered (${filteredQuestions.length})`}
            </button>

            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleSaveSelected}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <BookmarkPlus className="w-3 h-3" />
              <span>Save to Question Bank ({selectedIds.size})</span>
            </button>
          </div>

          <div className="space-y-2">
            {filteredQuestions.map((q) => {
              const checked = selectedIds.has(q.id);
              const alreadySaved = savedBankNorms.has(
                q.originalText.toLowerCase().replace(/\s+/g, ' ').trim()
              ) || savedBankNorms.has(q.normalisedText.toLowerCase().replace(/\s+/g, ' ').trim());

              return (
                <div
                  key={q.id}
                  className={`p-2.5 rounded-xl border space-y-1.5 ${
                    isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(q.id)) next.delete(q.id);
                          else next.add(q.id);
                          return next;
                        });
                      }}
                      className="mt-0.5 cursor-pointer shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap text-[9px]">
                        <span
                          className="px-1.5 py-0.5 rounded font-bold border inline-flex items-center gap-0.5"
                          style={{
                            backgroundColor: `${accentColor}16`,
                            borderColor: `${accentColor}35`,
                            color: accentColor,
                          }}
                        >
                          <FileText className="w-2.5 h-2.5" />
                          {q.sourceFilename} • p.{q.pageNumber}
                        </span>
                        <span className={isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}>
                          {q.examYear ?? 'Unknown Year'} • {q.questionType}
                          {q.marks ? ` • ${q.marks}M` : ''}
                          {q.commandWord ? ` • ${q.commandWord}` : ''}
                        </span>
                        {alreadySaved && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-semibold inline-flex items-center gap-0.5">
                            <Check className="w-2.5 h-2.5" />
                            <span>In Bank</span>
                          </span>
                        )}
                      </div>

                      <p className={`text-[11px] leading-relaxed ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                        {q.originalText}
                      </p>

                      <div className="flex items-center justify-between text-[9px] text-[#73767C]">
                        <span>Topic: {q.topic}{q.chapterTitle ? ` (${q.chapterTitle})` : ''}</span>
                        <span>Conf: {q.extractionConfidence}/{q.topicConfidence}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
