import React from 'react';
import { BarChart3, TrendingDown, TrendingUp } from 'lucide-react';
import { useStudioStore } from '@/studio/store/useStudioStore';

export const AnalyticsPage: React.FC = () => {
  const { analytics } = useStudioStore();
  const topics = analytics?.topicPerformance || [];
  const trend = analytics?.recentScoreTrend || [];

  const strongest = [...topics].sort((a, b) => b.accuracyPercentage - a.accuracyPercentage).slice(0, 3);
  const weakest = [...topics].sort((a, b) => a.accuracyPercentage - b.accuracyPercentage).slice(0, 3);

  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4">
          <div className="text-xs text-[#9CA3AF]">Evaluated Papers</div>
          <div className="text-2xl font-bold text-white mt-1">{analytics?.evaluatedAttempts ?? 0}</div>
        </div>
        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4">
          <div className="text-xs text-[#9CA3AF]">Overall Theory Accuracy</div>
          <div className="text-2xl font-bold text-[#34D399] mt-1">
            {analytics?.averageScorePercentage !== null && analytics?.averageScorePercentage !== undefined
              ? `${analytics.averageScorePercentage}%`
              : '—'}
          </div>
        </div>
        <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-4">
          <div className="text-xs text-[#9CA3AF]">Topics Assessed</div>
          <div className="text-2xl font-bold text-white mt-1">{topics.length}</div>
        </div>
      </div>

      {/* Score Progression */}
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#34D399]" />
          <span>Evaluated Score Trend</span>
        </h2>
        {trend.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#252A34] p-6 text-center text-xs text-[#9CA3AF]">
            Complete and evaluate at least one mock attempt to visualize score progression.
          </div>
        ) : (
          <div className="space-y-3">
            {trend.map((item) => (
              <div key={item.attemptId} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-white truncate max-w-[65%]">
                    {item.examTitle}{' '}
                    <span className="text-[#6B7280]">({item.submissionMode === 'handwritten_pdf' ? 'Handwritten' : 'Typed'})</span>
                  </span>
                  <span className="font-mono text-[#34D399]">
                    {item.awardedMarks}/{item.maxMarks} ({item.percentage}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#171B22] overflow-hidden border border-[#252A34]">
                  <div
                    className="h-full rounded-full bg-[#34D399]"
                    style={{ width: `${Math.min(100, Math.max(0, item.percentage))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Strong vs Weak Topics */}
      {topics.length > 0 && (
        <div className="grid md:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#34D399]" />
              <span>Strongest Topics</span>
            </h3>
            {strongest.map((t) => (
              <div key={t.topic} className="flex items-center justify-between text-xs py-2 border-b border-[#252A34] last:border-b-0">
                <div>
                  <div className="font-semibold text-white">{t.topic}</div>
                  <div className="text-[11px] text-[#9CA3AF]">{t.attemptsCount} evaluated answer(s)</div>
                </div>
                <div className="font-mono font-bold text-[#34D399]">{t.accuracyPercentage}%</div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-[#FF6B5A]" />
              <span>Needs Focused Revision</span>
            </h3>
            {weakest.map((t) => (
              <div key={t.topic} className="flex items-center justify-between text-xs py-2 border-b border-[#252A34] last:border-b-0">
                <div>
                  <div className="font-semibold text-white">{t.topic}</div>
                  <div className="text-[11px] text-[#9CA3AF]">
                    {t.totalAwardedMarks}/{t.totalMaxMarks} marks
                  </div>
                </div>
                <div className="font-mono font-bold text-[#FF6B5A]">{t.accuracyPercentage}%</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
