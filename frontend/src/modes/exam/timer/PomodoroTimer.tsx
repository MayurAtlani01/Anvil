import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipForward, X } from 'lucide-react';
import { Button, Chips, IconButton, SelectField, TextField } from '@/panel/ui';
import { useExamStore } from '@/store/useExamStore';
import { PomodoroPreset } from '@/types';
import { PRESET_DURATIONS } from './pomodoroEngine';
import { extractStudyFocusTitle } from '../utils/contentExtractors';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';
import { SyllabusSuggestionBanner } from '../components/SyllabusSuggestionBanner';
import { formatTimeAgo } from '@/utils/cn';
import { buildLocalDateKey } from '@/utils/sprint4Helpers';

interface PomodoroTimerProps {
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  onConsumePrefill?: () => void;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PomodoroTimer: React.FC<PomodoroTimerProps> = ({ prefillCapture, onConsumePrefill }) => {
  const {
    syllabusSubjects,
    pomodoroState,
    pomodoroSessions,
    syncPomodoro,
    startPomodoroTimer,
    pausePomodoroTimer,
    resumePomodoroTimer,
    resetPomodoroTimer,
    skipPomodoroTimerPhase,
    setPomodoroPreset,
    setPomodoroTarget,
  } = useExamStore();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [customFocusInput, setCustomFocusInput] = useState<string>(String(pomodoroState.focusMinutes));
  const [customBreakInput, setCustomBreakInput] = useState<string>(String(pomodoroState.breakMinutes));
  const [focusSuggestionCapture, setFocusSuggestionCapture] = useState<{
    text: string;
    url?: string;
    title?: string;
  } | null>(null);
  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  const studySuggestion = useMemo(
    () => suggestSyllabusMatch(syllabusSubjects, focusSuggestionCapture),
    [syllabusSubjects, focusSuggestionCapture],
  );

  // Reconcile on mount (handles completed alarms while panel was closed)
  useEffect(() => {
    syncPomodoro();
  }, [syncPomodoro]);

  // Populate focus session context when webpage capture triggers "Study This"
  useEffect(() => {
    if (!prefillCapture || !prefillCapture.text.trim()) return;
    const focusTitle = extractStudyFocusTitle(prefillCapture.text, prefillCapture.title);
    const match = suggestSyllabusMatch(subjectsRef.current, prefillCapture);
    setFocusSuggestionCapture(prefillCapture);

    setPomodoroTarget({
      focusTitle,
      focusContext: prefillCapture.text.trim().slice(0, 300),
      sourceUrl: prefillCapture.url || undefined,
      sourceTitle: prefillCapture.title || undefined,
      ...(match.confidence === 'high' && match.subjectId
        ? {
            subjectId: match.subjectId,
            subjectName: match.subjectName,
            chapterId: match.chapterId,
            chapterTitle: match.chapterTitle,
          }
        : {}),
    });
    onConsumePrefill?.();
  }, [prefillCapture, onConsumePrefill, setPomodoroTarget]);

  // Keep custom inputs synced when state updates externally
  useEffect(() => {
    setCustomFocusInput(String(pomodoroState.focusMinutes));
    setCustomBreakInput(String(pomodoroState.breakMinutes));
  }, [pomodoroState.focusMinutes, pomodoroState.breakMinutes]);

  // Display-only ticker while running; reconciles immediately upon deadline
  useEffect(() => {
    if (pomodoroState.status !== 'running' || pomodoroState.endTimestamp === null) {
      return;
    }

    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      if (pomodoroState.endTimestamp !== null && currentNow >= pomodoroState.endTimestamp) {
        syncPomodoro();
      }
    }, 300);

    return () => window.clearInterval(id);
  }, [pomodoroState.status, pomodoroState.endTimestamp, syncPomodoro]);

  const remainingMs = useMemo(() => {
    if (pomodoroState.status === 'running' && pomodoroState.endTimestamp !== null) {
      return Math.max(0, pomodoroState.endTimestamp - nowMs);
    }
    return pomodoroState.remainingMs;
  }, [pomodoroState.status, pomodoroState.endTimestamp, pomodoroState.remainingMs, nowMs]);

  const totalPhaseMs =
    (pomodoroState.phase === 'focus' ? pomodoroState.focusMinutes : pomodoroState.breakMinutes) * 60 * 1000;

  const progressPct =
    totalPhaseMs > 0
      ? Math.min(100, Math.max(0, Math.round(((totalPhaseMs - remainingMs) / totalPhaseMs) * 100)))
      : 0;

  const selectedSubject = syllabusSubjects.find((s) => s.id === pomodoroState.subjectId);
  const availableChapters = selectedSubject?.chapters || [];

  const todayStats = useMemo(() => {
    const todayPrefix = buildLocalDateKey(new Date());
    const todayList = pomodoroSessions.filter((s) => {
      if (!s.endedAt) return false;
      const parsed = new Date(s.endedAt);
      return !Number.isNaN(parsed.getTime()) && buildLocalDateKey(parsed) === todayPrefix;
    });
    const totalSeconds = todayList.reduce((acc, s) => acc + s.actualSeconds, 0);
    return {
      count: todayList.length,
      minutes: Math.round(totalSeconds / 60),
    };
  }, [pomodoroSessions]);

  const handleSelectPreset = async (preset: PomodoroPreset) => {
    if (pomodoroState.status === 'running') return;
    if (preset === 'custom') {
      const f = Math.min(180, Math.max(1, Number(customFocusInput) || 25));
      const b = Math.min(60, Math.max(1, Number(customBreakInput) || 5));
      await setPomodoroPreset('custom', f, b);
    } else {
      const cfg = PRESET_DURATIONS[preset];
      await setPomodoroPreset(preset, cfg.focusMinutes, cfg.breakMinutes);
    }
  };

  const handleApplyCustom = async () => {
    if (pomodoroState.status === 'running') return;
    const f = Math.min(180, Math.max(1, Math.round(Number(customFocusInput) || 25)));
    const b = Math.min(60, Math.max(1, Math.round(Number(customBreakInput) || 5)));
    setCustomFocusInput(String(f));
    setCustomBreakInput(String(b));
    await setPomodoroPreset('custom', f, b);
  };

  const isFocus = pomodoroState.phase === 'focus';
  const { status } = pomodoroState;
  const studying = [pomodoroState.focusTitle, pomodoroState.subjectName, pomodoroState.chapterTitle].filter(
    Boolean,
  );

  return (
    <div>
      <div className="text-center">
        <p className="text-sm font-bold text-soft">
          {isFocus ? `Round ${pomodoroState.completedCycles + 1}` : 'Break'}
          {status === 'paused' && ', paused'}
        </p>
        <p
          role="timer"
          className={`mt-1 text-[5.5rem] leading-none font-black tabular-nums tracking-[-0.06em] ${
            isFocus ? 'text-accent' : 'text-ink'
          }`}
        >
          {formatClock(remainingMs)}
        </p>
        {studying.length > 0 && <p className="mt-2 text-sm text-soft truncate">{studying.join(', ')}</p>}
        <div className="anvil-exam-progress-track mt-5 bg-raised">
          <div className="anvil-exam-progress-fill bg-accent" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <div className="flex items-center gap-2 mt-4">
        {status === 'idle' && (
          <Button kind="main" wide icon={Play} onClick={startPomodoroTimer}>
            {isFocus ? 'Start' : 'Start Break'}
          </Button>
        )}
        {status === 'running' && (
          <Button kind="main" wide icon={Pause} onClick={pausePomodoroTimer}>
            Pause
          </Button>
        )}
        {status === 'paused' && (
          <Button kind="main" wide icon={Play} onClick={resumePomodoroTimer}>
            Resume
          </Button>
        )}
        <IconButton icon={RotateCcw} label="Reset timer" className="w-12 h-12" onClick={resetPomodoroTimer} />
        <IconButton
          icon={SkipForward}
          label="Skip to the next part"
          className="w-12 h-12"
          onClick={skipPomodoroTimerPhase}
        />
      </div>

      {status === 'idle' && (
        <div className="mt-4">
          <Chips
            label="Length"
            options={[
              { id: '25_5', label: '25 / 5' },
              { id: '50_10', label: '50 / 10' },
              { id: 'custom', label: 'Custom' },
            ]}
            value={pomodoroState.preset}
            onChange={(preset) => void handleSelectPreset(preset)}
          />
          {pomodoroState.preset === 'custom' && (
            <div className="grid grid-cols-3 gap-2 items-end mt-3">
              <TextField
                label="Focus, min"
                type="number"
                min={1}
                max={180}
                value={customFocusInput}
                onChange={(e) => setCustomFocusInput(e.target.value)}
              />
              <TextField
                label="Break, min"
                type="number"
                min={1}
                max={60}
                value={customBreakInput}
                onChange={(e) => setCustomBreakInput(e.target.value)}
              />
              <Button className="h-11" onClick={() => void handleApplyCustom()}>
                Set
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="mt-6 space-y-3">
        <SyllabusSuggestionBanner
          suggestion={studySuggestion}
          currentSubjectId={pomodoroState.subjectId || ''}
          currentChapterId={pomodoroState.chapterId || ''}
          onApply={(sid, cid) => {
            const sub = syllabusSubjects.find((s) => s.id === sid);
            const ch = sub?.chapters.find((c) => c.id === cid);
            setPomodoroTarget({
              subjectId: sub?.id,
              subjectName: sub?.name,
              chapterId: ch?.id,
              chapterTitle: ch?.title,
            });
          }}
        />

        <div className="relative">
          <TextField
            label="Working on"
            placeholder="Optional"
            className="pr-11"
            value={pomodoroState.focusTitle || ''}
            onChange={(e) => setPomodoroTarget({ focusTitle: e.target.value })}
          />
          {pomodoroState.focusTitle && (
            <IconButton
              icon={X}
              label="Clear topic"
              className="absolute right-1 bottom-1"
              onClick={() =>
                setPomodoroTarget({
                  focusTitle: undefined,
                  focusContext: undefined,
                  sourceUrl: undefined,
                  sourceTitle: undefined,
                })
              }
            />
          )}
        </div>

        {syllabusSubjects.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <SelectField
              label="Subject"
              value={pomodoroState.subjectId || ''}
              onChange={(e) => {
                const sub = syllabusSubjects.find((s) => s.id === e.target.value);
                setPomodoroTarget({
                  subjectId: sub?.id,
                  subjectName: sub?.name,
                  chapterId: undefined,
                  chapterTitle: undefined,
                });
              }}
            >
              <option value="">Any</option>
              {syllabusSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Chapter"
              value={pomodoroState.chapterId || ''}
              disabled={availableChapters.length === 0}
              onChange={(e) => {
                const ch = availableChapters.find((c) => c.id === e.target.value);
                setPomodoroTarget({
                  subjectId: selectedSubject?.id,
                  subjectName: selectedSubject?.name,
                  chapterId: ch?.id,
                  chapterTitle: ch?.title,
                });
              }}
            >
              <option value="">Any</option>
              {availableChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </SelectField>
          </div>
        )}
      </div>

      <h2 className="mt-7 text-base font-extrabold tracking-tight">
        Today: {todayStats.minutes} min, {todayStats.count} {todayStats.count === 1 ? 'round' : 'rounds'}
      </h2>
      {pomodoroSessions.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {pomodoroSessions.slice(0, 15).map((s) => (
            <li key={s.id} className="py-2.5 flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block text-sm font-semibold truncate">
                  {[s.focusTitle, s.subjectName, s.chapterTitle].filter(Boolean).join(', ') || 'Focus round'}
                </span>
                <span className="block text-xs text-faint">{formatTimeAgo(s.endedAt)}</span>
              </span>
              <span
                className="text-sm font-bold text-accent whitespace-nowrap"
                title={`Planned ${s.plannedMinutes} min`}
              >
                {s.actualMinutes} min
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
