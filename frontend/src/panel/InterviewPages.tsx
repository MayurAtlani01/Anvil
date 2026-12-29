import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, Clock, FileText, Loader2, MessageCircleQuestion, Plus } from 'lucide-react';
import { interviewService } from '@/services';
import { useAuthStore } from '@/store/useAuthStore';
import { useToastStore } from '@/store/useToastStore';
import { HOME_VIEW, InterviewSectionId, resolveInterviewSection } from '@/store/useModeStore';
import { DifficultyLevel, InterviewSession, Question, ResumeAnalysis } from '@/types';
import { Modal } from '@/components/Modal';
import { canonicalizeRoundId, formatScoreLabel } from '@/utils/interviewHelpers';
import { cn } from '@/utils/cn';
import { openInterviewForPage, openInterviewSession } from '@/interview/jobPage';
import { LIVE_ROUND_ID } from '@/services/api/liveInterview';
import { Button, Card, Chips, Empty, Headline, Page, TextArea, TextField, Tile } from './ui';

type Category = 'all' | 'dsa' | 'system_design' | 'technical' | 'hr';

const CATEGORIES: Array<{ id: Category; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'dsa', label: 'DSA' },
  { id: 'system_design', label: 'System Design' },
  { id: 'technical', label: 'Core Tech' },
  { id: 'hr', label: 'Behavioral' },
];

const TRACKS = [
  { id: 'round-dsa', title: 'DSA & Algorithms', detail: '5 questions, 35 min' },
  { id: 'round-system_design', title: 'System Design', detail: '4 questions, 45 min' },
  { id: 'round-technical', title: 'Core Tech', detail: '4 questions, 30 min' },
  { id: 'round-hr', title: 'Behavioral', detail: '3 questions, 25 min' },
];

const ROUND_FOR_CATEGORY: Record<string, string> = {
  dsa: 'round-dsa',
  system_design: 'round-system-design',
};

const TITLES: Record<InterviewSectionId, [string, string]> = {
  questions: ['Practice', 'questions.'],
  mock: ['Talk it', 'out.'],
  resume: ['Resume', 'check.'],
  history: ['Past', 'rounds.'],
};

const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id.replace('_', ' ');

interface InterviewPagesProps {
  subView: string;
  searchQuery: string;
  onOpen: (section: InterviewSectionId | typeof HOME_VIEW) => void;
}

export const InterviewPages: React.FC<InterviewPagesProps> = ({ subView, searchQuery, onOpen }) => {
  const { addToast } = useToastStore();
  const userId = useAuthStore((s) => s.user?.id);
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [resume, setResume] = useState<ResumeAnalysis | null>(null);
  const [mock, setMock] = useState<InterviewSession | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextSessions, nextQuestions, nextResume] = await Promise.all([
        interviewService.getSessionHistory(),
        interviewService.getQuestionsForRound(),
        interviewService.getLastResumeAnalysis(),
      ]);
      setSessions(nextSessions);
      setQuestions(nextQuestions);
      setResume(nextResume);
    } catch (err) {
      console.error('[InterviewPages] Could not load interview data:', err);
    } finally {
      setIsLoaded(true);
    }
  }, []);

  // Signing in or out changes whose data is shown
  useEffect(() => {
    void load();
  }, [load, userId]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const handleChange = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      if (
        Object.keys(changes).some((k) => k.startsWith('anvil_interview_') || k.startsWith('anvil_resume_'))
      ) {
        void load();
      }
    };
    chrome.storage.onChanged.addListener(handleChange);
    return () => chrome.storage.onChanged.removeListener(handleChange);
  }, [load]);

  const startMock = async (roundId: string) => {
    if (isStarting) return;
    setIsStarting(true);
    try {
      setMock(await interviewService.startSession(roundId));
      onOpen('mock');
    } catch (err: any) {
      addToast({ type: 'warning', message: err.message || 'Could not start the round. Try again.' });
    } finally {
      setIsStarting(false);
    }
  };

  const finishMock = async () => {
    if (!mock) return;
    try {
      await interviewService.finishSession(mock.id);
      setMock(null);
      await load();
      onOpen('history');
    } catch {
      addToast({ type: 'error', message: 'Could not finish the round. Try again.' });
    }
  };

  if (subView === HOME_VIEW) {
    return (
      <div className="px-4 pb-6">
        <Headline lead="Interview soon?" word="TALK." />
        <Button
          kind="main"
          wide
          iconAfter={ArrowRight}
          className="mt-4"
          onClick={() =>
            void openInterviewForPage().catch(() =>
              addToast({ type: 'error', message: 'Could not open the interview. Try again.' }),
            )
          }
        >
          Interview for This Job
        </Button>
        <Button wide className="mt-2.5" onClick={() => onOpen('mock')}>
          {mock ? 'Continue Quick Mock' : 'Quick Mock'}
        </Button>
        <div className="grid grid-cols-3 gap-2.5 mt-3">
          <Tile
            icon={MessageCircleQuestion}
            label="Questions"
            note={questions.length || undefined}
            onClick={() => onOpen('questions')}
          />
          <Tile
            icon={FileText}
            label="Resume"
            note={resume ? `${resume.overallFitScore}%` : undefined}
            onClick={() => onOpen('resume')}
          />
          <Tile
            icon={Clock}
            label="History"
            note={sessions.length || undefined}
            onClick={() => onOpen('history')}
          />
        </div>
      </div>
    );
  }

  const section = resolveInterviewSection(subView);
  const [title, accent] = TITLES[section];

  return (
    <Page
      title={title}
      accent={accent}
      onBack={() => onOpen(HOME_VIEW)}
      action={
        section === 'questions' && (
          <Button kind="main" icon={Plus} className="h-9" onClick={() => setIsAdding(true)}>
            Add
          </Button>
        )
      }
    >
      {section === 'questions' && (
        <QuestionsSection
          questions={questions}
          searchQuery={searchQuery}
          isStarting={isStarting}
          onPractise={startMock}
        />
      )}
      {section === 'mock' &&
        (mock ? (
          <MockRound
            session={mock}
            onChange={(next) => {
              setMock(next);
              void load();
            }}
            onFinish={finishMock}
          />
        ) : (
          <TrackPicker isStarting={isStarting} onStart={startMock} />
        ))}
      {section === 'resume' && <ResumeSection resume={resume} onAnalysed={load} onPractise={startMock} />}
      {section === 'history' && !isLoaded && (
        <Loader2 className="w-6 h-6 mx-auto mt-10 animate-spin text-accent" aria-label="Loading" />
      )}
      {section === 'history' && isLoaded && (
        <HistorySection sessions={sessions} searchQuery={searchQuery} onStart={() => onOpen('mock')} />
      )}
      <AddQuestionDialog
        isOpen={isAdding}
        onClose={() => setIsAdding(false)}
        onSaved={() => {
          setIsAdding(false);
          void load();
        }}
      />
    </Page>
  );
};

const QuestionsSection: React.FC<{
  questions: Question[];
  searchQuery: string;
  isStarting: boolean;
  onPractise: (roundId: string) => void;
}> = ({ questions, searchQuery, isStarting, onPractise }) => {
  const [category, setCategory] = useState<Category>('all');
  const [difficulty, setDifficulty] = useState<DifficultyLevel | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const q = searchQuery.toLowerCase();
  const shown = questions.filter(
    (item) =>
      (category === 'all' || item.category === category) &&
      (difficulty === 'all' || item.difficulty === difficulty) &&
      (!q || [item.title, item.prompt, ...item.tags].some((text) => text.toLowerCase().includes(q))),
  );

  if (questions.length === 0) {
    return <Empty title="No questions yet." hint="Add one, or start a mock round." />;
  }

  return (
    <>
      <Chips label="Topic" options={CATEGORIES} value={category} onChange={setCategory} />
      <div className="mt-2 mb-3">
        <Chips
          label="Difficulty"
          options={[
            { id: 'all', label: 'Any level' },
            { id: 'easy', label: 'Easy' },
            { id: 'medium', label: 'Medium' },
            { id: 'hard', label: 'Hard' },
          ]}
          value={difficulty}
          onChange={(id) => setDifficulty(id as DifficultyLevel | 'all')}
        />
      </div>
      {shown.length === 0 && <Empty title="Nothing found." />}
      <ul className="space-y-2.5">
        {shown.map((item) => {
          const isOpen = openId === item.id;
          return (
            <li key={item.id} className="rounded-xl border border-line bg-card">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenId(isOpen ? null : item.id)}
                className="w-full p-4 flex items-start gap-3 text-left"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-faint capitalize">
                    {[
                      categoryLabel(item.category),
                      item.difficulty,
                      item.frequencyRank && item.frequencyRank <= 3 ? 'asked often' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <span className="block mt-1 text-sm font-bold leading-snug text-ink">{item.title}</span>
                </span>
                <ChevronDown
                  className={cn('w-4 h-4 mt-1 text-soft transition-transform', isOpen && 'rotate-180')}
                />
              </button>
              {isOpen && (
                <div className="px-4 pb-4 space-y-3 text-sm leading-relaxed text-soft">
                  <p className="whitespace-pre-line">{item.prompt}</p>
                  {item.hints && item.hints.length > 0 && (
                    <Reveal label="Hint">
                      <ul className="space-y-1">
                        {item.hints.map((hint, i) => (
                          <li key={i}>{hint}</li>
                        ))}
                      </ul>
                    </Reveal>
                  )}
                  {item.rubrics && item.rubrics.length > 0 && (
                    <Reveal label="What a good answer covers">
                      <ul className="space-y-1">
                        {item.rubrics.map((rubric, i) => (
                          <li key={i}>{rubric}</li>
                        ))}
                      </ul>
                    </Reveal>
                  )}
                  {item.sampleAnswer && (
                    <Reveal label="Sample answer">
                      <pre className="font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {item.sampleAnswer}
                      </pre>
                    </Reveal>
                  )}
                  <Button
                    kind="main"
                    disabled={isStarting}
                    onClick={() => onPractise(ROUND_FOR_CATEGORY[item.category] ?? 'round-tech-depth')}
                  >
                    Practise in a Mock
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
};

const Reveal: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <details className="rounded-lg bg-raised px-3.5 py-2.5 group">
    <summary className="flex items-center justify-between cursor-pointer list-none text-sm font-bold text-ink">
      {label}
      <ChevronDown className="w-4 h-4 text-soft transition-transform group-open:rotate-180" />
    </summary>
    <div className="pt-2 text-ink">{children}</div>
  </details>
);

const TrackPicker: React.FC<{ isStarting: boolean; onStart: (roundId: string) => void }> = ({
  isStarting,
  onStart,
}) => {
  const [trackId, setTrackId] = useState(TRACKS[0].id);
  return (
    <>
      <div className="space-y-2" role="radiogroup" aria-label="Round">
        {TRACKS.map((track) => (
          <button
            key={track.id}
            type="button"
            role="radio"
            aria-checked={trackId === track.id}
            onClick={() => setTrackId(track.id)}
            className={cn(
              'w-full rounded-xl border bg-card p-4 text-left transition',
              trackId === track.id ? 'border-accent' : 'border-line hover:border-faint',
            )}
          >
            <span className="block text-sm font-bold text-ink">{track.title}</span>
            <span className="block mt-0.5 text-xs text-soft">{track.detail}</span>
          </button>
        ))}
      </div>
      <Button kind="main" wide className="mt-4" disabled={isStarting} onClick={() => onStart(trackId)}>
        {isStarting ? 'Starting...' : 'Start Round'}
      </Button>
    </>
  );
};

const MockRound: React.FC<{
  session: InterviewSession;
  onChange: (session: InterviewSession) => void;
  onFinish: () => void;
}> = ({ session, onChange, onFinish }) => {
  const { addToast } = useToastStore();
  const [answer, setAnswer] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const question = session.questions[session.currentQuestionIndex];

  const submit = async () => {
    if (!question || !answer.trim() || isChecking) return;
    setIsChecking(true);
    try {
      onChange(await interviewService.submitAnswer(session.id, question.id, answer.trim()));
      setAnswer('');
    } catch {
      addToast({ type: 'error', message: 'Could not check your answer. Try again.' });
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="space-y-3">
      {question && (
        <Card>
          <p className="text-xs font-bold text-faint capitalize">
            {session.currentQuestionIndex + 1} of {session.questions.length} ·{' '}
            {categoryLabel(question.category)} · {question.difficulty}
          </p>
          <h2 className="mt-1.5 text-lg font-extrabold leading-snug tracking-tight text-ink">
            {question.title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-soft whitespace-pre-line">{question.prompt}</p>
        </Card>
      )}
      <TextArea label="Your answer" rows={6} value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <div className="flex gap-2">
        <Button className="flex-1" onClick={onFinish} disabled={isChecking}>
          Finish Round
        </Button>
        <Button
          kind="main"
          className="flex-1"
          disabled={isChecking || !answer.trim()}
          onClick={() => void submit()}
        >
          {isChecking ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Checking...
            </>
          ) : (
            'Check Answer'
          )}
        </Button>
      </div>
      {session.answers.map((given, i) => (
        <Card key={i}>
          <div className="flex items-center justify-between text-sm font-bold text-ink">
            <span>Question {i + 1}</span>
            {given.feedback && <span className="text-accent">{given.feedback.score}/100</span>}
          </div>
          <p className="mt-1 text-xs text-soft line-clamp-2">{given.answerText}</p>
          {given.feedback?.strengths[0] && (
            <p className="mt-2 text-xs text-ink">{given.feedback.strengths[0]}</p>
          )}
        </Card>
      ))}
    </div>
  );
};

const ResumeSection: React.FC<{
  resume: ResumeAnalysis | null;
  onAnalysed: () => Promise<void>;
  onPractise: (roundId: string) => void;
}> = ({ resume, onAnalysed, onPractise }) => {
  const { addToast } = useToastStore();
  const [isReading, setIsReading] = useState(false);

  const upload = async (file: File) => {
    setIsReading(true);
    try {
      await interviewService.uploadResumeFile(file);
      await onAnalysed();
    } catch (err: any) {
      addToast({ type: 'error', message: err?.message || 'Could not read this resume. Try another file.' });
    } finally {
      setIsReading(false);
    }
  };

  return (
    <div className="space-y-3">
      {resume && (
        <Card className="space-y-4">
          <div>
            <p className="text-sm font-bold text-soft">{resume.targetRole}</p>
            <p className="text-5xl font-black tracking-[-0.05em] text-accent">{resume.overallFitScore}%</p>
          </div>
          <List title="Strong" items={resume.keyStrengths} />
          <List title="Missing" items={resume.skillGaps} />
          {resume.recommendedRounds.length > 0 && (
            <div>
              <h2 className="text-sm font-extrabold text-ink">Practise next</h2>
              <div className="flex flex-wrap gap-2 mt-2">
                {resume.recommendedRounds.map((round) => (
                  <Button
                    key={round}
                    className="bg-raised"
                    onClick={() => onPractise(canonicalizeRoundId(round))}
                  >
                    {round}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}
      <label
        className={cn(
          'flex items-center justify-center gap-2 h-12 rounded-full text-base font-extrabold cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent',
          resume ? 'border border-line bg-card text-ink hover:border-accent' : 'bg-accent text-on-accent',
          isReading && 'opacity-50 pointer-events-none',
        )}
      >
        {isReading ? 'Reading...' : resume ? 'Upload a New One' : 'Upload Resume'}
        <input
          type="file"
          accept=".pdf,.docx,.txt,.md"
          className="sr-only"
          disabled={isReading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          }}
        />
      </label>
      {!resume && <p className="text-center text-xs text-faint">PDF, Word or text</p>}
    </div>
  );
};

const List: React.FC<{ title: string; items: string[] }> = ({ title, items }) =>
  items.length === 0 ? null : (
    <div>
      <h2 className="text-sm font-extrabold text-ink">{title}</h2>
      <ul className="mt-1.5 space-y-1 text-sm text-soft">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );

const HistorySection: React.FC<{
  sessions: InterviewSession[];
  searchQuery: string;
  onStart: () => void;
}> = ({ sessions, searchQuery, onStart }) => {
  const q = searchQuery.trim().toLowerCase();
  const shown = sessions.filter(
    (s) =>
      !q || [s.roundTitle, s.overallFeedback?.summary].some((text) => (text || '').toLowerCase().includes(q)),
  );

  if (sessions.length === 0) {
    return (
      <Empty title="No rounds yet.">
        <Button kind="main" onClick={onStart}>
          Start a Mock
        </Button>
      </Empty>
    );
  }
  if (shown.length === 0) return <Empty title="Nothing found." />;

  return (
    <ul className="space-y-2.5">
      {shown.map((s) => (
        <li key={s.id}>
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-ink">{s.roundTitle}</h2>
                <p className="mt-0.5 text-xs text-faint">
                  {new Date(s.startTime).toLocaleDateString()} · {s.questions.length} questions
                </p>
              </div>
              <span className="text-sm font-extrabold text-accent whitespace-nowrap">
                {s.status === 'completed' ? formatScoreLabel(s.overallFeedback?.totalScore) : 'Not finished'}
              </span>
            </div>
            {s.overallFeedback && (
              <p className="mt-2 text-sm leading-relaxed text-soft">{s.overallFeedback.summary}</p>
            )}
            {s.roundId === LIVE_ROUND_ID && (
              <Button className="mt-3 bg-raised" onClick={() => void openInterviewSession(s.id)}>
                {s.status === 'completed' ? 'Open Report' : 'Continue'}
              </Button>
            )}
          </Card>
        </li>
      ))}
    </ul>
  );
};

const EMPTY_QUESTION = { title: '', prompt: '', subject: '', topic: '', hint: '' };

const AddQuestionDialog: React.FC<{ isOpen: boolean; onClose: () => void; onSaved: () => void }> = ({
  isOpen,
  onClose,
  onSaved,
}) => {
  const { addToast } = useToastStore();
  const [form, setForm] = useState(EMPTY_QUESTION);
  const [isSaving, setIsSaving] = useState(false);
  const field = (name: keyof typeof EMPTY_QUESTION) => ({
    value: form[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [name]: e.target.value }),
  });

  const save = async () => {
    if (!form.title.trim() || isSaving) return;
    setIsSaving(true);
    try {
      await interviewService.addQuestion({
        id: `q-user-${Date.now()}`,
        title: form.title.trim(),
        prompt: form.prompt.trim() || form.title.trim(),
        mode: 'interview',
        category: 'technical',
        difficulty: 'medium',
        tags: [form.subject.trim(), form.topic.trim()].filter(Boolean),
        hints: form.hint.trim() ? [form.hint.trim()] : [],
      });
      setForm(EMPTY_QUESTION);
      onSaved();
    } catch {
      addToast({ type: 'error', message: 'Could not save the question. Try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New question"
      footer={
        <Button kind="main" wide disabled={!form.title.trim() || isSaving} onClick={() => void save()}>
          Save Question
        </Button>
      }
    >
      <div className="space-y-4">
        <TextField label="Question" autoFocus {...field('title')} />
        <TextArea label="Details, optional" rows={3} {...field('prompt')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Subject" {...field('subject')} />
          <TextField label="Topic" {...field('topic')} />
        </div>
        <TextArea label="Hint, optional" rows={2} {...field('hint')} />
      </div>
    </Modal>
  );
};
