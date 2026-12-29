import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Coffee,
  Flame,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  BookOpen,
} from 'lucide-react';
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
  isDark: boolean;
  accentColor: string;
  contrastText: string;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PomodoroTimer: React.FC<PomodoroTimerProps> = ({
  prefillCapture,
  onConsumePrefill,
  isDark,
  accentColor,
  contrastText,
}) => {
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
  const [customFocusInput, setCustomFocusInput] = useState<string>(
    String(pomodoroState.focusMinutes)
  );
  const [customBreakInput, setCustomBreakInput] = useState<string>(
    String(pomodoroState.breakMinutes)
  );
  const [focusSuggestionCapture, setFocusSuggestionCapture] = useState<{
    text: string;
    url?: string;
    title?: string;
  } | null>(null);
  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  const studySuggestion = useMemo(
    () => suggestSyllabusMatch(syllabusSubjects, focusSuggestionCapture),
    [syllabusSubjects, focusSuggestionCapture]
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
    (pomodoroState.phase === 'focus'
      ? pomodoroState.focusMinutes
      : pomodoroState.breakMinutes) *
    60 *
    1000;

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

  const isLocked = pomodoroState.status !== 'idle';
  const selectClass = `w-full px-2 py-1.5 rounded-lg text-[11px] font-medium border focus:outline-none ${
    isDark
      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4]'
      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
  }`;

  return (
    <div className="space-y-3">
      {/* Main Timer Card */}
      <div
        className={`p-3.5 rounded-xl border space-y-3 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        {/* Phase & Status Header */}
        <div className="flex items-center justify-between">
          <span
            className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider border inline-flex items-center gap-1"
            style={
              pomodoroState.phase === 'focus'
                ? {
                    backgroundColor: `${accentColor}18`,
                    borderColor: `${accentColor}40`,
                    color: accentColor,
                  }
                : {
                    backgroundColor: 'rgba(52, 211, 153, 0.14)',
                    borderColor: 'rgba(52, 211, 153, 0.35)',
                    color: '#34D399',
                  }
            }
          >
            {pomodoroState.phase === 'focus' ? (
              <Flame className="w-3 h-3" />
            ) : (
              <Coffee className="w-3 h-3" />
            )}
            <span>{pomodoroState.phase === 'focus' ? 'Focus Session' : 'Break Time'}</span>
          </span>

          <span
            className={`text-[10px] font-mono font-semibold uppercase ${
              isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'
            }`}
          >
            {pomodoroState.status}
          </span>
        </div>

        {/* Countdown Clock */}
        <div className="text-center py-1 space-y-2">
          <div
            className={`text-4xl font-black font-mono tracking-tight ${
              isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'
            }`}
          >
            {formatClock(remainingMs)}
          </div>

          <div
            className="anvil-exam-progress-track"
            style={{ backgroundColor: isDark ? '#17191C' : '#E5E7EB' }}
          >
            <div
              className="anvil-exam-progress-fill"
              style={{
                width: `${progressPct}%`,
                backgroundColor: pomodoroState.phase === 'focus' ? accentColor : '#34D399',
              }}
            />
          </div>

          {(pomodoroState.focusTitle || pomodoroState.subjectName) && (
            <div className="space-y-1">
              {pomodoroState.focusTitle && (
                <div
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md inline-block max-w-full truncate ${
                    isDark ? 'bg-[#17191C] text-[#F5F5F4]' : 'bg-[#FFFFFF] text-[#111827]'
                  }`}
                >
                  Focus: {pomodoroState.focusTitle}
                </div>
              )}
              {pomodoroState.subjectName && (
                <div
                  className={`text-[10px] flex items-center justify-center gap-1 ${
                    isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'
                  }`}
                >
                  <BookOpen className="w-3 h-3" style={{ color: accentColor }} />
                  <span>
                    {pomodoroState.subjectName}
                    {pomodoroState.chapterTitle ? ` › ${pomodoroState.chapterTitle}` : ''}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Timer Controls */}
        <div className="flex items-center justify-center gap-2">
          {pomodoroState.status === 'idle' && (
            <button
              type="button"
              onClick={startPomodoroTimer}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Start {pomodoroState.phase === 'focus' ? 'Focus' : 'Break'}</span>
            </button>
          )}

          {pomodoroState.status === 'running' && (
            <button
              type="button"
              onClick={pausePomodoroTimer}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
          )}

          {pomodoroState.status === 'paused' && (
            <button
              type="button"
              onClick={resumePomodoroTimer}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Resume</span>
            </button>
          )}

          <button
            type="button"
            onClick={resetPomodoroTimer}
            title="Reset timer"
            className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1 cursor-pointer ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD] hover:text-[#F5F5F4]'
                : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={skipPomodoroTimerPhase}
            title="Skip current phase"
            className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1 cursor-pointer ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD] hover:text-[#F5F5F4]'
                : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>Skip</span>
          </button>
        </div>

        {/* Presets */}
        <div className={`pt-2.5 border-t space-y-2 ${isDark ? 'border-[#202327]' : 'border-[#E5E7EB]'}`}>
          <div className="flex items-center justify-between">
            <span className={`text-[10px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
              Timer Preset
            </span>
            {isLocked && (
              <span className={`text-[9px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                Reset to change duration
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: '25_5', label: '25 / 5 min' },
                { id: '50_10', label: '50 / 10 min' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((p) => {
              const active = pomodoroState.preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={isLocked}
                  onClick={() => handleSelectPreset(p.id)}
                  style={
                    active
                      ? {
                          backgroundColor: `${accentColor}18`,
                          borderColor: `${accentColor}45`,
                          color: accentColor,
                        }
                      : undefined
                  }
                  className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? ''
                      : isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {pomodoroState.preset === 'custom' && (
            <div className="grid grid-cols-3 gap-1.5 items-end pt-1">
              <div>
                <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                  Focus (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  disabled={isLocked}
                  value={customFocusInput}
                  onChange={(e) => setCustomFocusInput(e.target.value)}
                  className={selectClass}
                />
              </div>
              <div>
                <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                  Break (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  disabled={isLocked}
                  value={customBreakInput}
                  onChange={(e) => setCustomBreakInput(e.target.value)}
                  className={selectClass}
                />
              </div>
              <button
                type="button"
                disabled={isLocked}
                onClick={handleApplyCustom}
                style={{ backgroundColor: accentColor, color: contrastText }}
                className="py-1.5 px-2 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50"
              >
                Apply
              </button>
            </div>
          )}
        </div>

        {/* Captured Study Focus Context + Syllabus Association */}
        <div className={`pt-2 border-t space-y-2 ${isDark ? 'border-[#202327]' : 'border-[#E5E7EB]'}`}>
          <SyllabusSuggestionBanner
            suggestion={studySuggestion}
            currentSubjectId={pomodoroState.subjectId || ''}
            currentChapterId={pomodoroState.chapterId || ''}
            isDark={isDark}
            accentColor={accentColor}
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

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className={`text-[10px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                Study Focus Topic
              </label>
              {pomodoroState.focusTitle && (
                <button
                  type="button"
                  onClick={() =>
                    setPomodoroTarget({
                      focusTitle: undefined,
                      focusContext: undefined,
                      sourceUrl: undefined,
                      sourceTitle: undefined,
                    })
                  }
                  className="text-[10px] text-[#73767C] hover:text-rose-400 cursor-pointer"
                >
                  Clear focus
                </button>
              )}
            </div>
            <input
              type="text"
              value={pomodoroState.focusTitle || ''}
              onChange={(e) => setPomodoroTarget({ focusTitle: e.target.value })}
              placeholder="Optional topic or captured webpage focus..."
              className={selectClass}
            />
          </div>

          <label className={`block text-[10px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
            Studying Subject & Chapter
          </label>
          <div className="grid grid-cols-2 gap-2">
            <select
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
              className={selectClass}
            >
              <option value="">General Study</option>
              {syllabusSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={pomodoroState.chapterId || ''}
              disabled={!selectedSubject || availableChapters.length === 0}
              onChange={(e) => {
                const ch = availableChapters.find((c) => c.id === e.target.value);
                setPomodoroTarget({
                  subjectId: selectedSubject?.id,
                  subjectName: selectedSubject?.name,
                  chapterId: ch?.id,
                  chapterTitle: ch?.title,
                });
              }}
              className={`${selectClass} disabled:opacity-50`}
            >
              <option value="">All Chapters</option>
              {availableChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Today's Study Stats */}
      <div className="grid grid-cols-2 gap-2">
        <div
          className={`p-3 rounded-xl border text-center ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className="text-lg font-black font-mono" style={{ color: accentColor }}>
            {todayStats.count}
          </div>
          <div className={`text-[10px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Sessions Today
          </div>
        </div>

        <div
          className={`p-3 rounded-xl border text-center ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className={`text-lg font-black font-mono ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {todayStats.minutes}m
          </div>
          <div className={`text-[10px] font-semibold ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Focused Today
          </div>
        </div>
      </div>

      {/* Session History */}
      <div
        className={`p-3 rounded-xl border space-y-2 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            <Clock className="w-3.5 h-3.5" style={{ color: accentColor }} />
            <span>Study Session History</span>
          </span>
          <span className={`text-[10px] font-mono ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
            {pomodoroSessions.length} total
          </span>
        </div>

        {pomodoroSessions.length === 0 ? (
          <p className={`text-[11px] text-center py-3 ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
            Complete a focus session to record your study history.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {pomodoroSessions.slice(0, 15).map((s) => (
              <div
                key={s.id}
                className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                  isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                }`}
              >
                <div className="min-w-0">
                  <div className={`text-[11px] font-semibold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                    {s.focusTitle ? `${s.focusTitle} • ` : ''}
                    {s.subjectName || 'General Study'}
                    {s.chapterTitle ? ` › ${s.chapterTitle}` : ''}
                  </div>
                  <div className={`text-[9px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                    {formatTimeAgo(s.endedAt)} • {s.plannedMinutes}m target
                  </div>
                </div>
                <span
                  className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0"
                  style={{
                    backgroundColor: `${accentColor}16`,
                    color: accentColor,
                  }}
                >
                  {s.actualMinutes}m
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
