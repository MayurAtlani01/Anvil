import React, { useState } from 'react';
import { ArrowRight, Mail } from 'lucide-react';
import { ForgeAuthLayout, ForgeButton, ForgeNotice, Mood } from '../components/ForgeAuthLayout';
import { AuthInput } from '../components/AuthInput';
import { forgotPassword, validateEmail } from '../services/authService';
import { extensionQuery } from '../services/extensionBridge';

interface ForgotPasswordPageProps {
  onNavigate: (path: string) => void;
}

const STAGE: Record<Mood, { lead: string; word: string }> = {
  idle: { lead: 'Forgot it?', word: 'NO SWEAT.' },
  bad: { lead: 'Hmm.', word: 'NOPE.' },
  good: { lead: 'Check your', word: 'INBOX.' },
};

export const ForgotPasswordPage: React.FC<ForgotPasswordPageProps> = ({ onNavigate }) => {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [mood, setMood] = useState<Mood>('idle');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const loginPath = `/login${extensionQuery()}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const invalid = validateEmail(email);
    setError(invalid);
    if (invalid) {
      setMood('bad');
      return;
    }

    setIsSubmitting(true);
    try {
      await forgotPassword(email);
      setMood('good');
    } catch (err: any) {
      setError(err?.message || 'Could not send the reset link. Please try again.');
      setMood('bad');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ForgeAuthLayout
      {...STAGE[mood]}
      mood={mood}
      headerPrompt="Remembered your password?"
      headerActionLabel="Log In"
      onHeaderAction={() => onNavigate(loginPath)}
      onLogoClick={() => onNavigate('/')}
    >
      {mood === 'good' ? (
        <div className="space-y-5">
          <ForgeNotice>
            If an ANVIL ID exists for <strong>{email.trim()}</strong>, a reset link is on its way. It expires in 30
            minutes.
          </ForgeNotice>
          <ForgeButton type="button" onClick={() => onNavigate(loginPath)}>
            Back to Log In
          </ForgeButton>
          <button
            type="button"
            onClick={() => setMood('idle')}
            className="w-full text-sm font-semibold text-[#FF6B5A] hover:text-[#FF7A6A] cursor-pointer"
          >
            Use another email
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          <AuthInput
            id="forgot-email"
            className="!h-14 !rounded-2xl !text-base"
            type="email"
            label="Email Address"
            placeholder="Email Address"
            icon={Mail}
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(undefined);
              setMood('idle');
            }}
            error={error}
          />
          <ForgeButton type="submit" disabled={isSubmitting}>
            Send Reset Link
            <ArrowRight className="w-5 h-5" />
          </ForgeButton>
        </form>
      )}
    </ForgeAuthLayout>
  );
};
