import React, { useState } from 'react';
import { Mail, ArrowRight, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout';
import { AuthInput } from '../components/AuthInput';
import { PasswordInput } from '../components/PasswordInput';
import {
  validateEmail,
  validatePasswordStrength,
  getAuthSource,
} from '../services/authService';
import '../auth.css';

interface ForgotPasswordPageProps {
  onNavigate: (path: string) => void;
}

type ResetStep = 'request' | 'instructions' | 'reset';

export const ForgotPasswordPage: React.FC<ForgotPasswordPageProps> = ({ onNavigate }) => {
  const [step, setStep] = useState<ResetStep>('request');
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [confirmError, setConfirmError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);

  const sourceSuffix = getAuthSource() === 'extension' ? '?source=extension' : '';

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateEmail(email);
    setEmailError(err);
    if (err) return;
    setStep('instructions');
  };

  const handleResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const pErr = validatePasswordStrength(newPassword);
    const cErr = !confirmPassword
      ? 'Please confirm your new password.'
      : newPassword !== confirmPassword
      ? 'Passwords do not match.'
      : undefined;

    setPasswordError(pErr);
    setConfirmError(cErr);
    if (pErr || cErr) return;

    setNotice(
      'New password validated. Password reset submission will be connected to the backend in the next phase.'
    );
  };

  return (
    <AuthLayout
      headlineTop="Reset Your"
      headlineAccent="ANVIL ID."
      tagline="Recover access to your unified ANVIL account."
      headerPrompt="Remembered your password?"
      headerActionLabel="Log In"
      onHeaderAction={() => onNavigate(`/login${sourceSuffix}`)}
      onLogoClick={() => onNavigate('/')}
    >
      {step === 'request' && (
        <form onSubmit={handleRequestSubmit} noValidate className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#F5F5F5]">Forgot Password</h2>
            <p className="text-xs sm:text-sm text-[#A7A7A7]">
              Enter the email address associated with your ANVIL ID.
            </p>
          </div>

          <AuthInput
            id="forgot-email"
            type="email"
            label="Email Address"
            placeholder="Email Address"
            icon={Mail}
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError(undefined);
            }}
            error={emailError}
          />

          <button
            type="submit"
            className="w-full h-12 rounded-full bg-[#FF6B5A] hover:bg-[#FF7A6A] active:bg-[#FF5A48] text-[#111111] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Send Reset Instructions</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate(`/login${sourceSuffix}`)}
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-[#A7A7A7] hover:text-[#F5F5F5] pt-1 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Log In</span>
          </button>
        </form>
      )}

      {step === 'instructions' && (
        <div className="space-y-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#FF6B5A] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-[#F5F5F5]">Check Your Inbox</h2>
              <p className="text-xs sm:text-sm text-[#A7A7A7] leading-relaxed">
                When backend email delivery is enabled, reset instructions will be sent to{' '}
                <span className="text-[#F5F5F5] font-medium">{email.trim()}</span>.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setStep('reset')}
              className="w-full h-11 rounded-full bg-[#1B1B1B] hover:bg-[#222222] border border-[#2A2A2A] text-[#F5F5F5] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              Preview Reset Password Form
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/login${sourceSuffix}`)}
              className="w-full h-11 rounded-full bg-[#FF6B5A] hover:bg-[#FF7A6A] text-[#111111] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>Return to Log In</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 'reset' && (
        <form onSubmit={handleResetSubmit} noValidate className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#F5F5F5]">Set New Password</h2>
            <p className="text-xs sm:text-sm text-[#A7A7A7]">
              Choose a strong password for your ANVIL ID.
            </p>
          </div>

          <PasswordInput
            id="reset-new-password"
            label="New Password"
            placeholder="New Password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => {
              setNewPassword(e.target.value);
              if (passwordError) setPasswordError(undefined);
            }}
            error={passwordError}
          />

          <PasswordInput
            id="reset-confirm-password"
            label="Confirm New Password"
            placeholder="Confirm New Password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (confirmError) setConfirmError(undefined);
            }}
            error={confirmError}
          />

          {notice && (
            <div
              role="status"
              className="rounded-xl bg-[#1B1B1B] border border-[#2A2A2A] px-4 py-3 text-xs text-[#A7A7A7]"
            >
              {notice}
            </div>
          )}

          <button
            type="submit"
            className="w-full h-12 rounded-full bg-[#FF6B5A] hover:bg-[#FF7A6A] active:bg-[#FF5A48] text-[#111111] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Reset Password</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      )}
    </AuthLayout>
  );
};
