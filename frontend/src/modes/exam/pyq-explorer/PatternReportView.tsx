import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, Download, Pencil, Printer, X } from 'lucide-react';
import { Facts, ListToolbar, RowMenu } from '@/panel/list';
import { Button, Card, Chips, Empty, IconButton, SelectField } from '@/panel/ui';
import {
  ExamBankQuestion,
  PyqConfidence,
  PyqExtractedQuestion,
  PyqPatternReport,
  PyqQuestionType,
} from '@/types';
import { buildPrintablePyqReportHtml, buildPyqCsvExport } from './patternEngine';
import { MathText } from '@/components/MathText';

interface PatternReportViewProps {
  report: PyqPatternReport;
  existingQuestionBank: ExamBankQuestion[];
  searchQuery: string;
  onEditReview: () => void;
  onNewAnalysis: () => void;
  onSaveToQuestionBank: (
    selected: PyqExtractedQuestion[],
  ) => Promise<{ saved: number; skippedDuplicates: number }>;
  onUpdateGroupStatus: (groupId: string, status: 'confirmed' | 'rejected') => void;
}

type ReportSubTab = 'overview' | 'repeats' | 'coverage' | 'questions';

export const PatternReportView: React.FC<PatternReportViewProps> = ({
  report,
  existingQuestionBank,
  searchQuery,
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

  const activeQuestions = useMemo(() => report.questions.filter((q) => !q.removed), [report.questions]);

  const chapterOptions = useMemo(() => {
    const map = new Map<string, string>();
    activeQuestions.forEach((q) => {
      if (q.chapterId && q.chapterTitle) map.set(q.chapterId, q.chapterTitle);
    });
    return Array.from(map.entries());
  }, [activeQuestions]);

  const savedBankNorms = useMemo(
    () => new Set(existingQuestionBank.map((b) => b.questionText.toLowerCase().replace(/\s+/g, ' ').trim())),
    [existingQuestionBank],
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
      `${res.saved} saved.${res.skippedDuplicates > 0 ? ` You already had ${res.skippedDuplicates}.` : ''}`,
    );
  };

  const maxTopicCount = Math.max(1, ...report.topicFrequencies.map((t) => t.questionCount));
  const repeatCount = report.similarityGroups.filter((g) => g.reviewStatus !== 'rejected').length;
  const { years, hasUnknownYear, rows: yearRows } = report.yearTrends;
  const { coveredTopics, uncoveredTopics, hasSyllabus } = report.syllabusCoverage;
  const allSelected = filteredQuestions.length > 0 && selectedIds.size === filteredQuestions.length;

  return (
    <div>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onNewAnalysis}
          className="flex items-center gap-2 h-9 text-sm font-bold text-accent"
        >
          <ArrowLeft className="w-4 h-4" />
          Papers
        </button>
        <RowMenu
          label="Report options"
          className="-mr-2"
          items={[
            {
              icon: Pencil,
              label:
                report.summary.questionsNeedingReview > 0
                  ? `Check questions (${report.summary.questionsNeedingReview})`
                  : 'Edit questions',
              onClick: onEditReview,
            },
            { icon: Printer, label: 'Print', onClick: handlePrintReport },
            { icon: Download, label: 'Download as CSV', onClick: handleExportCsv },
          ]}
        />
      </div>

      <h2 className="mt-1 text-xl font-black tracking-tight">{report.subjectName}</h2>
      <Facts
        items={[
          report.summary.papersProcessed === report.summary.papersUploaded
            ? `${report.summary.papersUploaded} ${report.summary.papersUploaded === 1 ? 'paper' : 'papers'}`
            : `${report.summary.papersProcessed} of ${report.summary.papersUploaded} papers read`,
          `${report.summary.totalExtractedQuestions} questions`,
          report.summary.uniqueQuestions !== report.summary.totalExtractedQuestions &&
            `${report.summary.uniqueQuestions} different`,
          `${report.summary.topicsIdentified} topics`,
        ]}
      />
      {report.aiNotice && <p className="mt-2 text-sm text-soft">{report.aiNotice}</p>}

      <div className="my-4">
        <Chips
          label="Report part"
          options={[
            { id: 'overview', label: 'Topics' },
            { id: 'repeats', label: `Repeats ${repeatCount}` },
            { id: 'coverage', label: 'My syllabus' },
            { id: 'questions', label: `Questions ${filteredQuestions.length}` },
          ]}
          value={subTab}
          onChange={setSubTab}
        />
      </div>

      {subTab === 'overview' && (
        <div className="space-y-6">
          <section>
            <h3 className="text-base font-extrabold tracking-tight">Asked the most</h3>
            <div className="mt-2 space-y-3">
              {report.topicFrequencies.map((tf) => (
                <button
                  key={tf.topic}
                  type="button"
                  onClick={() => {
                    setTopicDrill(tf.topic);
                    setSubTab('questions');
                  }}
                  className="w-full text-left group"
                >
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-bold group-hover:text-accent">{tf.topic}</span>
                    <span className="text-xs text-faint whitespace-nowrap">
                      {tf.questionCount}×, in {tf.paperFrequencyPct}% of papers
                    </span>
                  </span>
                  <span className="block mt-1.5 h-2 rounded-full overflow-hidden bg-raised">
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${Math.round((tf.questionCount / maxTopicCount) * 100)}%` }}
                    />
                  </span>
                </button>
              ))}
            </div>
          </section>

          {(years.length > 0 || hasUnknownYear) && (
            <section>
              <h3 className="text-base font-extrabold tracking-tight">By year</h3>
              <div className="mt-1 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-faint border-b border-line">
                      <th className="text-left py-2 pr-2 font-semibold">Topic</th>
                      {years.map((y) => (
                        <th key={y} className="text-right py-2 pl-3 font-semibold">
                          {y}
                        </th>
                      ))}
                      {hasUnknownYear && <th className="text-right py-2 pl-3 font-semibold">No year</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {yearRows.slice(0, 10).map((row) => (
                      <tr key={row.topic} className="border-b border-line">
                        <td className="py-2 pr-2 font-semibold">{row.topic}</td>
                        {[...years.map(String), ...(hasUnknownYear ? ['Unknown'] : [])].map((y) => (
                          <td
                            key={y}
                            className={`text-right py-2 pl-3 tabular-nums ${
                              row.yearCounts[y] > 0 ? 'font-extrabold text-accent' : 'text-faint'
                            }`}
                          >
                            {row.yearCounts[y] || 0}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="grid grid-cols-2 gap-5">
            <CountList
              title="Kinds"
              rows={[
                ...report.patternStats.questionTypes.slice(0, 6).map((t) => [t.type, t.count] as const),
                ['With parts', report.patternStats.multiPartCount] as const,
              ]}
            />
            <CountList
              title="They say"
              rows={report.patternStats.commandWords.slice(0, 6).map((w) => [w.word, w.count] as const)}
            />
          </div>

          {report.marksSummary.questionsWithMarks > 0 && (
            <section>
              <CountList
                title="Marks"
                rows={[
                  ...report.marksSummary.byTopic.slice(0, 5).map((m) => [m.topic, m.totalMarks] as const),
                  ['Short questions, up to 4 marks', report.marksSummary.shortCount] as const,
                  ['Long questions, 5 marks or more', report.marksSummary.longCount] as const,
                  ['All marks together', report.marksSummary.totalObservedMarks] as const,
                ]}
              />
            </section>
          )}

          <p className="text-xs text-faint">
            This counts what came before. It does not predict the next paper.
          </p>
        </div>
      )}

      {subTab === 'repeats' && (
        <div className="space-y-2.5">
          {report.similarityGroups.length === 0 ? (
            <Empty title="No repeats here." hint="Add more years to find them." />
          ) : (
            report.similarityGroups.map((grp) => {
              const members = grp.questionIds
                .map((id) => activeQuestions.find((q) => q.id === id))
                .filter((q): q is PyqExtractedQuestion => Boolean(q));
              if (members.length < 2) return null;

              return (
                <Card key={grp.id} className={grp.reviewStatus === 'rejected' ? 'opacity-50' : undefined}>
                  <div className="flex items-start gap-1">
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base font-extrabold tracking-tight leading-snug">
                        {grp.conceptLabel}
                      </h3>
                      <Facts
                        items={[
                          `${members.length}×`,
                          grp.matchKind.replace(/_/g, ' '),
                          grp.source === 'ai' && 'found by AI',
                        ]}
                      />
                    </div>
                    <div className="flex -mr-2 -mt-1.5">
                      <IconButton
                        icon={Check}
                        label="Yes, a repeat"
                        aria-pressed={grp.reviewStatus === 'confirmed'}
                        className={grp.reviewStatus === 'confirmed' ? '!text-emerald-500' : undefined}
                        onClick={() => onUpdateGroupStatus(grp.id, 'confirmed')}
                      />
                      <IconButton
                        icon={X}
                        label="Not a repeat"
                        aria-pressed={grp.reviewStatus === 'rejected'}
                        className={grp.reviewStatus === 'rejected' ? '!text-rose-500' : undefined}
                        onClick={() => onUpdateGroupStatus(grp.id, 'rejected')}
                      />
                    </div>
                  </div>
                  {grp.rationale && <p className="mt-1 text-sm text-soft">{grp.rationale}</p>}
                  <ul className="mt-2 divide-y divide-line">
                    {members.map((m) => (
                      <li key={m.id} className="py-2.5 last:pb-0">
                        <p className="text-sm leading-relaxed">
                          <MathText text={m.originalText} />
                        </p>
                        <Facts
                          items={[
                            m.examYear,
                            m.marks && `${m.marks} marks`,
                            m.sourceFilename,
                            `page ${m.pageNumber}`,
                          ]}
                        />
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })
          )}
        </div>
      )}

      {subTab === 'coverage' &&
        (!hasSyllabus ? (
          <Empty title="No syllabus yet." hint="Add your syllabus to see which parts were asked." />
        ) : (
          <div className="space-y-6">
            <CountList
              title={`Asked before (${coveredTopics.length})`}
              empty="Nothing matched yet. Set the chapters under “Edit questions”."
              rows={coveredTopics.map(
                (ct) => [`${ct.chapterTitle} · ${ct.topicTitle}`, ct.questionCount] as const,
              )}
            />
            <section>
              <h3 className="text-base font-extrabold tracking-tight">
                Not asked so far ({uncoveredTopics.length})
              </h3>
              <ul className="mt-1 text-sm text-soft space-y-1.5">
                {uncoveredTopics.map((ut) => (
                  <li key={`${ut.chapterId}_${ut.topicTitle}`}>
                    {ut.chapterTitle} · {ut.topicTitle}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-faint">These can still come in your exam.</p>
            </section>
          </div>
        ))}

      {subTab === 'questions' && (
        <div>
          <ListToolbar
            filtersOn={
              yearFilter !== 'all' ||
              typeFilter !== 'all' ||
              chapterFilter !== 'all' ||
              marksFilter !== 'all' ||
              confFilter !== 'all'
            }
            filters={
              <>
                <SelectField label="Year" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
                  <option value="all">All</option>
                  {years.map((y) => (
                    <option key={y} value={String(y)}>
                      {y}
                    </option>
                  ))}
                  {hasUnknownYear && <option value="unknown">No year</option>}
                </SelectField>
                <SelectField
                  label="Kind"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as PyqQuestionType | 'all')}
                >
                  <option value="all">All</option>
                  {report.patternStats.questionTypes.map((qt) => (
                    <option key={qt.type} value={qt.type}>
                      {qt.type}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="Chapter"
                  value={chapterFilter}
                  onChange={(e) => setChapterFilter(e.target.value)}
                >
                  <option value="all">All</option>
                  {chapterOptions.map(([cid, title]) => (
                    <option key={cid} value={cid}>
                      {title}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="Marks"
                  value={marksFilter}
                  onChange={(e) => setMarksFilter(e.target.value as typeof marksFilter)}
                >
                  <option value="all">All</option>
                  <option value="has_marks">Marks known</option>
                  <option value="short">Up to 4</option>
                  <option value="long">5 or more</option>
                </SelectField>
                <SelectField
                  label="How sure"
                  value={confFilter}
                  onChange={(e) => setConfFilter(e.target.value as typeof confFilter)}
                >
                  <option value="all">All</option>
                  <option value="high">Read clearly</option>
                  <option value="medium">Fairly sure</option>
                  <option value="low">Not sure</option>
                </SelectField>
              </>
            }
          >
            <button
              type="button"
              onClick={() =>
                setSelectedIds(allSelected ? new Set() : new Set(filteredQuestions.map((q) => q.id)))
              }
              className="h-9 text-sm font-bold text-soft hover:text-ink"
            >
              {allSelected ? 'Select none' : 'Select all'}
            </button>
            {selectedIds.size > 0 && (
              <Button kind="main" className="h-9" onClick={handleSaveSelected}>
                Save {selectedIds.size}
              </Button>
            )}
          </ListToolbar>

          {saveFeedback && (
            <p role="status" className="mb-3 text-sm font-bold text-accent">
              {saveFeedback}
            </p>
          )}
          {topicDrill && (
            <button
              type="button"
              onClick={() => setTopicDrill(null)}
              className="mb-3 h-8 px-3.5 rounded-full bg-ink text-canvas text-xs font-bold inline-flex items-center gap-2 max-w-full"
            >
              <span className="truncate">{topicDrill}</span>
              <X className="w-3.5 h-3.5 shrink-0" aria-label="Show all topics" />
            </button>
          )}
          {filteredQuestions.length === 0 && <Empty title="Nothing found." />}

          <div className="space-y-2.5">
            {filteredQuestions.map((q) => {
              const alreadySaved =
                savedBankNorms.has(q.originalText.toLowerCase().replace(/\s+/g, ' ').trim()) ||
                savedBankNorms.has(q.normalisedText.toLowerCase().replace(/\s+/g, ' ').trim());

              return (
                <label
                  key={q.id}
                  className="flex items-start gap-3 rounded-xl border border-line bg-card p-4"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(q.id)}
                    onChange={() => {
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(q.id)) next.delete(q.id);
                        else next.add(q.id);
                        return next;
                      });
                    }}
                    className="mt-0.5 w-4 h-4 accent-accent shrink-0"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm leading-relaxed">
                      <MathText text={q.originalText} />
                    </span>
                    <Facts
                      items={[
                        q.topic,
                        q.chapterTitle,
                        q.examYear,
                        q.marks && `${q.marks} marks`,
                        q.questionType,
                        q.commandWord,
                        q.sourceFilename,
                        `page ${q.pageNumber}`,
                        (q.extractionConfidence === 'low' || q.topicConfidence === 'low') && 'not sure',
                      ]}
                    />
                    {alreadySaved && <span className="text-xs font-bold text-accent">In your questions</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

const CountList: React.FC<{
  title: string;
  rows: ReadonlyArray<readonly [string, number]>;
  empty?: string;
}> = ({ title, rows, empty = 'None found.' }) => (
  <section className="min-w-0">
    <h3 className="text-base font-extrabold tracking-tight">{title}</h3>
    {rows.length === 0 && <p className="mt-1 text-sm text-soft">{empty}</p>}
    <dl className="mt-1 text-sm">
      {rows.map(([name, count]) => (
        <div key={name} className="flex justify-between gap-3 py-1">
          <dt className="min-w-0 text-soft">{name}</dt>
          <dd className="font-bold tabular-nums">{count}</dd>
        </div>
      ))}
    </dl>
  </section>
);
