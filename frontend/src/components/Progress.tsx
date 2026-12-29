import React, { useEffect } from 'react';
import { useProgressStore } from '@/store/useProgressStore';
import { formatTimeAgo } from '@/utils/cn';
import { LoadingState } from './LoadingState';

export const Progress: React.FC = () => {
  const { stats, isLoading, loadStats } = useProgressStore();

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  if (isLoading || !stats) return <LoadingState type="card" count={2} />;

  const hours = Math.floor(stats.totalStudyTimeMinutes / 60);
  const minutes = stats.totalStudyTimeMinutes % 60;
  const facts: Array<[string, string | number]> = [
    ['Studied', hours > 0 ? `${hours}h ${minutes}m` : `${minutes} min`],
    ['Cards reviewed', stats.cardsReviewed],
    ['Cards due', stats.cardsDueToday],
    ['Questions solved', stats.questionsSolved],
    ['Correct', `${stats.accuracyRate}%`],
    ['Interviews done', stats.interviewsCompleted],
  ];

  return (
    <div className="space-y-6">
      <p className="flex items-end gap-2">
        <span className="text-7xl leading-[0.9] font-black tracking-[-0.06em] text-accent">
          {stats.streakDays}
        </span>
        <span className="text-base font-bold text-soft">
          {stats.streakDays === 1 ? 'day' : 'days'} in a row
        </span>
      </p>

      <dl className="divide-y divide-line text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between py-2.5">
            <dt className="text-soft">{label}</dt>
            <dd className="font-extrabold">{value}</dd>
          </div>
        ))}
      </dl>

      {stats.topicPerformance?.length > 0 && (
        <section>
          <h3 className="text-base font-extrabold tracking-tight">Topics</h3>
          <ul className="mt-2 space-y-3">
            {stats.topicPerformance.map((topic) => (
              <li key={topic.topic}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="truncate">{topic.topic}</span>
                  <span className="text-soft whitespace-nowrap">
                    {topic.correct} of {topic.total}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-raised overflow-hidden">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${topic.accuracy}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {stats.recentActivity.length > 0 && (
        <section>
          <h3 className="text-base font-extrabold tracking-tight">Lately</h3>
          <ul className="mt-1 divide-y divide-line text-sm">
            {stats.recentActivity.slice(0, 5).map((act) => (
              <li key={act.id} className="py-2.5 flex justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold first-letter:uppercase">
                    {act.activityType.replace(/_/g, ' ')}
                  </span>
                  <span className="block text-xs text-faint truncate">
                    {act.metadata?.title ||
                      act.metadata?.roundTitle ||
                      act.metadata?.questionTitle ||
                      act.mode}
                  </span>
                </span>
                <span className="text-xs text-faint whitespace-nowrap">{formatTimeAgo(act.date)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
