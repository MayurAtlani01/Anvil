import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { ForgeAuthLayout, ForgeButton, ForgeNotice, Mood, passwordMetal } from '../components/ForgeAuthLayout';
import { PasswordInput } from '../components/PasswordInput';
import { resetPassword, takeTokenFromUrl, validatePasswordStrength } from '../services/authService';

interface ResetPasswordPageProps {
  onNavigate: (path: string) => void;
}

// Read once at module scope of the page load: StrictMode runs state initializers twice, and the
// first read removes the token from the address bar.
let pendingToken = '';
function initialToken(): string {
  pendingToken = takeTokenFromUrl() || pendingToken;
  return pendingToken;
}

export const ResetPasswordPage: React.FC<ResetPasswordPageProps> = ({ onNavigate }) => {
  const [token] = useState(initialToken);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mood, setMood] = useState<Mood>(token ? 'idle' : 'bad');
  const done = mood === 'good';
  const stage = !token
    ? { lead: 'This link is', word: 'BROKEN.' }
    : done
    ? { lead: 'Good as', word: 'NEW.' }
    : mood === 'bad'
    ? { lead: 'Hmm.', word: 'NOPE.' }
    : { lead: 'Forge it', word: 'STRONGER.' };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      password: validatePasswordStrength(password),
      confirm: password === confirm ? undefined : 'Passwords do not match.',
    };
    setErrors(next);
    if (isSubmitting) return;
    if (next.password || next.confirm) {
      setMood('bad');
      return;
    }

    setIsSubmitting(true);
    setNotice(null);
    try {
      await resetPassword(token, password);
      setMood('good');
    } catch (err: any) {
      setNotice(err?.message || 'Could not reset your password.');
      setMood('bad');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ForgeAuthLayout
      {...stage}
      mood={mood}
      passwordStage={passwordMetal(password)}
      headerPrompt="Remembered your password?"
      headerActionLabel="Log In"
      onHeaderAction={() => onNavigate('/login')}
      onLogoClick={() => onNavigate('/')}
    >
      {done || !token ? (
        <div className="space-y-4">
          <ForgeNotice>
            {done
              ? 'Your password was changed and all devices were logged out.'
              : 'This reset link is incomplete. Please request a new one.'}
          </ForgeNotice>
          <ForgeButton
            type="button"
            onClick={() => onNavigate(done ? '/login' : '/forgot-password')}>
            <span>{done ? 'Log In' : 'Request New Link'}</span>
            <ArrowRight className="w-4 h-4" />
          </ForgeButton>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-3.5" onInput={() => setMood('idle')}>
          <PasswordInput
            id="reset-new-password"
            className="!h-14 !rounded-2xl !text-base"
            label="New Password"
            placeholder="New Password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
          />
          <PasswordInput
            id="reset-confirm-password"
            className="!h-14 !rounded-2xl !text-base"
            label="Confirm New Password"
            placeholder="Confirm New Password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={errors.confirm}
          />
          {notice && <ForgeNotice>{notice}</ForgeNotice>}
          <ForgeButton type="submit" disabled={isSubmitting}>
            <span>Reset Password</span>
            <ArrowRight className="w-4 h-4" />
          </ForgeButton>
        </form>
      )}
    </ForgeAuthLayout>
  );
};
