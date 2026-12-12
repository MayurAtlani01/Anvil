import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  FileStack,
  GraduationCap,
  Layers,
  Upload,
} from 'lucide-react';
import { useStudioStore } from '@/store/useStudioStore';

export const DashboardPage: React.FC = () => {
  const {
    analytics,
    capabilities,
    exams,
    attempts,
    subjects,
    bridgeSubjectHint,
    setActiveNav,
    setStudioStep,
    setActiveExamId,
    setActiveAttemptId,
  } = useStudioStore();

  const evaluatedAttempts = attempts.filter((a) => a.status === 'evaluated');

  return (
    <div className="space-y-6">
      {/* Welcome / Bridge Context */}
      {bridgeSubjectHint && (
        <div className="rounded-xl bg-[#34D399]/10 border border-[#34D399]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#34D399] uppercase tracking-wider">
              Launched from ANVIL Chrome Extension
            </div>
            <p className="text-sm text-[#F3F4F6] mt-0.5">
              Subject context: <span className="font-semibold">{bridgeSubjectHint}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setStudioStep('configure');
              setActiveNav('studio');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#34D399] text-[#0B0D10] text-xs font-bold hover:opacity-90 shrink-0"
          >
            <span>Open AI Exam Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* AI Configuration Notice if Unconfigured */}
      {capabilities && !capabilities.aiConfigured && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-amber-300">AI Provider Not Configured on Backend</div>
            <p className="text-amber-100/80 leading-relaxed">
              You can upload and parse study PDFs and PYQs locally right now. Set <code className="font-mono">AI_API_KEY</code> in <code className="font-mono">backend/.env</code> to enable mock paper generation, handwritten answer-sheet OCR, and rubric grading.
            </p>
          </div>
        </div>
      )}

      {/* Key Workspace Metrics (Real DB Counts Only) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4 space-y-1">
          <div className="text-xs text-[#9CA3AF] flex items-center justify-between">
            <span>Study Resources</span>
            <FileStack className="w-4 h-4 text-[#34D399]" />
          </div>
          <div className="text-2xl font-bold text-white">{analytics?.totalResources ?? 0}</div>
          <div className="text-[11px] text-[#6B7280]">{subjects.length} subject(s) created</div>
        </div>

        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4 space-y-1">
          <div className="text-xs text-[#9CA3AF] flex items-center justify-between">
            <span>Mock Exams</span>
            <GraduationCap className="w-4 h-4 text-[#34D399]" />
          </div>
          <div className="text-2xl font-bold text-white">{analytics?.totalExamsGenerated ?? 0}</div>
          <div className="text-[11px] text-[#6B7280]">Generated practice papers</div>
        </div>

        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4 space-y-1">
          <div className="text-xs text-[#9CA3AF] flex items-center justify-between">
            <span>Evaluated Attempts</span>
            <CheckCircle2 className="w-4 h-4 text-[#34D399]" />
          </div>
          <div className="text-2xl font-bold text-white">{analytics?.evaluatedAttempts ?? 0}</div>
          <div className="text-[11px] text-[#6B7280]">{analytics?.totalAttempts ?? 0} total attempts</div>
        </div>

        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4 space-y-1">
          <div className="text-xs text-[#9CA3AF] flex items-center justify-between">
            <span>Average Score</span>
            <BarChart3 className="w-4 h-4 text-[#FF6B5A]" />
          </div>
          <div className="text-2xl font-bold text-white">
            {analytics?.averageScorePercentage !== null && analytics?.averageScorePercentage !== undefined
              ? `${analytics.averageScorePercentage}%`
              : '—'}
          </div>
          <div className="text-[11px] text-[#6B7280]">
            {evaluatedAttempts.length > 0 ? 'Across evaluated theory papers' : 'No evaluated exams yet'}
          </div>
        </div>
      </div>

      {/* Primary Action Launchpad */}
      <div className="grid md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => {
            setStudioStep('configure');
            setActiveNav('studio');
          }}
          className="rounded-2xl bg-[#171B22] hover:bg-[#1D222B] border border-[#252A34] hover:border-[#34D399]/50 p-5 text-left transition-all group"
        >
          <div className="w-10 h-10 rounded-xl bg-[#34D399]/15 border border-[#34D399]/30 flex items-center justify-center text-[#34D399] mb-3">
            <GraduationCap className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-bold text-white group-hover:text-[#34D399] transition-colors">
            Start AI Exam Studio
          </h2>
          <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
            Configure a University Pattern or Custom Practice mock paper, attempt timed or upload handwritten PDFs, and receive rubric evaluation.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('resources')}
          className="rounded-2xl bg-[#171B22] hover:bg-[#1D222B] border border-[#252A34] hover:border-[#353C4A] p-5 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 mb-3">
            <Upload className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-bold text-white">Upload Study Materials</h2>
          <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
            Organize syllabus PDFs, lecture notes, question banks, and past papers by subject so generated mocks cite real sources.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('pyq-explorer')}
          className="rounded-2xl bg-[#171B22] hover:bg-[#1D222B] border border-[#252A34] hover:border-[#353C4A] p-5 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-[#FF6B5A]/15 border border-[#FF6B5A]/30 flex items-center justify-center text-[#FF6B5A] mb-3">
            <Layers className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-bold text-white">Explore PYQ Patterns</h2>
          <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
            Analyze multiple past papers to discover topic frequency, year-wise trends, command words, and recurring questions.
          </p>
        </button>
      </div>

      {/* Recent Exams & Attempts */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#34D399]" />
              <span>Recent Mock Papers</span>
            </h3>
            <button
              type="button"
              onClick={() => setActiveNav('history')}
              className="text-xs text-[#34D399] hover:underline"
            >
              View all
            </button>
          </div>
          {exams.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#252A34] p-6 text-center text-xs text-[#9CA3AF]">
              No mock papers generated yet. Upload a PDF or configure a mock paper in AI Exam Studio.
            </div>
          ) : (
            <div className="space-y-2.5">
              {exams.slice(0, 4).map((exam) => (
                <div
                  key={exam.id}
                  className="rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{exam.title}</div>
                    <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                      {exam.totalMarks} marks · {exam.durationMinutes} min · {exam.questionCount} Qs
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveExamId(exam.id);
                      setStudioStep('paper');
                      setActiveNav('studio');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#34D399]/15 text-[#34D399] text-[11px] font-semibold hover:bg-[#34D399]/25 shrink-0"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#FF6B5A]" />
              <span>Recent Attempts</span>
            </h3>
            <button
              type="button"
              onClick={() => setActiveNav('history')}
              className="text-xs text-[#34D399] hover:underline"
            >
              History
            </button>
          </div>
          {attempts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#252A34] p-6 text-center text-xs text-[#9CA3AF]">
              No exam attempts recorded yet. Start a timed exam or upload a handwritten answer sheet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {attempts.slice(0, 4).map((att) => (
                <div
                  key={att.id}
                  className="rounded-xl bg-[#171B22] border border-[#252A34] px-3.5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white capitalize">
                      {att.submissionMode === 'handwritten_pdf' ? 'Handwritten PDF' : 'Timed Exam'} ·{' '}
                      <span className="text-[#34D399]">{att.status.replace('_', ' ')}</span>
                    </div>
                    <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                      {att.status === 'evaluated'
                        ? `Score: ${att.totalAwardedMarks ?? 0}/${att.maxMarks ?? 0} (${att.percentage ?? 0}%)`
                        : `Started ${new Date(att.startedAt).toLocaleDateString()}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveExamId(att.examId);
                      setActiveAttemptId(att.id);
                      setStudioStep(
                        att.status === 'evaluated'
                          ? 'results'
                          : att.submissionMode === 'handwritten_pdf'
                          ? 'handwritten'
                          : 'exam'
                      );
                      setActiveNav('studio');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#1D222B] border border-[#252A34] text-xs font-medium text-[#E5E7EB] hover:border-[#34D399]/50 shrink-0"
                  >
                    {att.status === 'evaluated' ? 'Report' : 'Resume'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
