import React, { useEffect, useState } from 'react';
import { ArrowRight, FileText, Loader2, X } from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import { Button, Chips, IconButton, Switch, TextArea } from '@/panel/ui';
import { LiveSession, Mood, liveInterview } from '@/services/api/liveInterview';
import { validateResumeFile } from '@/utils/interviewHelpers';
import { SavedResume, getSavedResume, saveResume, takeJobDraft } from './jobPage';

const MOODS: Array<{ id: Mood; label: string }> = [
  { id: 'friendly', label: 'Friendly' },
  { id: 'strict', label: 'Strict' },
  { id: 'quiet', label: 'Silent' },
];

export const RoomSetup: React.FC<{ onStart: (session: LiveSession) => void }> = ({ onStart }) => {
  const { isAuthenticated, isLoading: isSigningIn, signIn } = useAuthStore();
  const [jobText, setJobText] = useState('');
  const [resume, setResume] = useState<SavedResume | null>(null);
  const [mood, setMood] = useState<Mood>('friendly');
  const [panel, setPanel] = useState(false);
  const [codeRound, setCodeRound] = useState(false);
  const [busy, setBusy] = useState<'start' | 'resume' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void takeJobDraft().then((draft) => draft && setJobText(draft.text));
    void getSavedResume().then(setResume);
  }, []);

  const run = async (what: 'start' | 'resume', work: () => Promise<void>) => {
    setBusy(what);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const addResume = (file: File) =>
    run('resume', async () => {
      const check = validateResumeFile(file);
      if (!check.valid) throw new Error(check.reason);
      const { fileName, text } = await liveInterview.readResume(file);
      const next = { name: fileName, text };
      await saveResume(next);
      setResume(next);
    });

  const start = () =>
    run('start', async () =>
      onStart(await liveInterview.start({ jobText, resumeText: resume?.text ?? '', mood, panel, codeRound })),
    );

  return (
    <main className="min-h-screen grid lg:grid-cols-[1.1fr_1fr] gap-x-16 gap-y-8 content-center items-center max-w-6xl mx-auto px-6 py-10">
      <div className="room-glow" />
      <h1 className="relative">
        <span className="block text-3xl font-extrabold tracking-tight text-ink">They will ask.</span>
        <span className="big-word room-word block">TALK.</span>
      </h1>

      <div className="relative space-y-5">
        <TextArea
          label="The job"
          rows={9}
          placeholder="Paste the job description"
          maxLength={20000}
          value={jobText}
          onChange={(e) => setJobText(e.target.value)}
        />

        {resume ? (
          <div className="flex items-center gap-3 rounded-xl border border-line bg-card pl-4 pr-2 h-12">
            <FileText className="w-4 h-4 text-accent shrink-0" />
            <span className="flex-1 truncate text-sm font-bold">{resume.name}</span>
            <IconButton
              icon={X}
              label="Remove resume"
              onClick={() => void saveResume(null).then(() => setResume(null))}
            />
          </div>
        ) : (
          <label className="flex items-center justify-center gap-2 h-12 rounded-full border border-line bg-card text-sm font-bold cursor-pointer hover:border-accent focus-within:outline focus-within:outline-2 focus-within:outline-accent">
            {busy === 'resume' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
            {busy === 'resume' ? 'Reading...' : 'Add Your Resume'}
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md"
              className="sr-only"
              disabled={busy !== null || !isAuthenticated}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void addResume(file);
              }}
            />
          </label>
        )}

        <div>
          <p className="mb-2 text-xs font-bold text-soft">Interviewer</p>
          <Chips label="Interviewer" options={MOODS} value={mood} onChange={setMood} />
          <div className="mt-2">
            <Switch label="Panel of three" on={panel} onChange={setPanel} />
            <Switch label="Code task" on={codeRound} onChange={setCodeRound} />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm font-bold text-accent">
            {error}
          </p>
        )}
        {isAuthenticated ? (
          <Button
            kind="main"
            wide
            iconAfter={busy === 'start' ? undefined : ArrowRight}
            disabled={busy !== null || jobText.trim().length < 80}
            onClick={() => void start()}
          >
            {busy === 'start' ? 'Preparing Questions...' : 'Start Interview'}
          </Button>
        ) : (
          <Button kind="main" wide disabled={isSigningIn} onClick={() => void signIn()}>
            Sign In to Start
          </Button>
        )}
        <p className="text-xs text-faint">
          Google turns your voice into text, and its AI reads the job, resume and answers.
        </p>
      </div>
    </main>
  );
};
