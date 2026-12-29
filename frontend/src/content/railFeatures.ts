import type { ComponentType, CSSProperties } from 'react';
import {
  BarChart3,
  BookMarked,
  Bookmark,
  CircleHelp,
  FileText,
  Languages,
  Layers,
  Lightbulb,
  ListOrdered,
  Mic,
  Pencil,
  Repeat,
  Sigma,
  StickyNote,
  Timer,
  Volume2,
  Zap,
} from 'lucide-react';
import type { ActiveMode } from './ModeSwitchToast';

export type CollapsedFeatureId = 'annotate' | 'read' | 'meaning' | 'translate' | 'flashcards';

export type InterviewFeatureId = 'rounds' | 'resume' | 'stats' | 'bookmarks' | 'mock';

export type ExamFeatureId =
  | 'syllabus'
  | 'formulas'
  | 'timer'
  | 'pyqs'
  | 'patterns'
  | 'revision'
  | 'quizzes';

export interface RailFeature {
  id: string;
  label: string;
  /** Shown for a moment after turning the feature on, when the next step is on the page. */
  hint?: string;
  icon: ComponentType<{ className?: string; style?: CSSProperties }>;
}

export const MODE_NAMES: Record<ActiveMode, string> = {
  reading: 'Reading',
  exam: 'Exam',
  interview: 'Interview',
};

export const RAIL_FEATURES: Record<ActiveMode, RailFeature[]> = {
  reading: [
    { id: 'annotate', label: 'Mark', hint: 'Select text to mark it', icon: Pencil },
    { id: 'read', label: 'Listen', icon: Volume2 },
    { id: 'meaning', label: 'Meaning', hint: 'Select a word', icon: Lightbulb },
    { id: 'translate', label: 'Translate', hint: 'Select text to translate', icon: Languages },
    { id: 'flashcards', label: 'Flashcard', hint: 'Select text for a card', icon: Layers },
  ],
  exam: [
    { id: 'syllabus', label: 'Syllabus', icon: BookMarked },
    { id: 'formulas', label: 'Formulas', icon: Sigma },
    { id: 'timer', label: 'Timer', icon: Timer },
    { id: 'pyqs', label: 'Questions', icon: CircleHelp },
    { id: 'patterns', label: 'Repeats', icon: Repeat },
    { id: 'revision', label: 'Notes', icon: StickyNote },
    { id: 'quizzes', label: 'Quiz', icon: Zap },
  ],
  interview: [
    { id: 'rounds', label: 'Rounds', icon: ListOrdered },
    { id: 'resume', label: 'Resume', icon: FileText },
    { id: 'stats', label: 'Stats', icon: BarChart3 },
    { id: 'bookmarks', label: 'Saved', icon: Bookmark },
    { id: 'mock', label: 'Mock', icon: Mic },
  ],
};
