import React from 'react';
import { BookOpen, Briefcase, GraduationCap } from 'lucide-react';

export type ActiveMode = 'reading' | 'interview' | 'exam';

const MODES = {
  reading: { title: 'Reading', icon: BookOpen },
  interview: { title: 'Interview', icon: Briefcase },
  exam: { title: 'Exam', icon: GraduationCap },
};

/** Says for a moment which mode is on, after it was changed somewhere else. */
export const ModeSwitchToast: React.FC<{ mode: ActiveMode }> = ({ mode }) => {
  const { title, icon: Icon } = MODES[mode] ?? MODES.reading;
  return (
    <div className="anvil-mode-toast" role="status">
      <Icon size={18} /> {title} mode
    </div>
  );
};
