import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { ForgeAuthLayout, ForgeButton, ForgeNotice, Mood } from '../components/ForgeAuthLayout';
import { takeTokenFromUrl, verifyEmail } from '../services/authService';

interface VerifyEmailPageProps {
  onNavigate: (path: string) => void;
}

const STAGE: Record<Mood, { lead: string; word: string }> = {
  idle: { lead: 'Checking.', word: 'HOLD ON.' },
  bad: { lead: 'Hmm.', word: 'NOPE.' },
  good: { lead: 'Your email is', word: 'VERIFIED.' },
};

export const VerifyEmailPage: React.FC<VerifyEmailPageProps> = ({ onNavigate }) => {
  const [message, setMessage] = useState('Verifying your email...');
  const [mood, setMood] = useState<Mood>('idle');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // the link is single-use
    started.current = true;

    const token = takeTokenFromUrl();
    if (!token) {
      setMessage('This verification link is incomplete. Request a new one from your account page.');
      setMood('bad');
      return;
    }
    verifyEmail(token).then(
      () => {
        setMessage('Your email is verified.');
        setMood('good');
      },
      (err) => {
        setMessage(err?.message || 'This verification link is invalid or has expired.');
        setMood('bad');
      }
    );
  }, []);

  return (
    <ForgeAuthLayout
      {...STAGE[mood]}
      mood={mood}
      headerPrompt="Back to"
      headerActionLabel="ANVIL Home"
      onHeaderAction={() => onNavigate('/')}
      onLogoClick={() => onNavigate('/')}
    >
      <div className="space-y-4">
        <ForgeNotice>{message}</ForgeNotice>
        <ForgeButton type="button" onClick={() => onNavigate('/account')}>
          <span>Go to Your Account</span>
          <ArrowRight className="w-4 h-4" />
        </ForgeButton>
      </div>
    </ForgeAuthLayout>
  );
};
