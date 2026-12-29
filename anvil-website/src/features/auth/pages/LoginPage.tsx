import React, { useEffect, useState } from 'react';
import { Mail, ArrowRight } from 'lucide-react';
import { ForgeAuthLayout, ForgeButton, ForgeNotice, Mood } from '../components/ForgeAuthLayout';
import { AuthInput } from '../components/AuthInput';
import { PasswordInput } from '../components/PasswordInput';
import { SocialLogin } from '../components/SocialLogin';
import {
  validateLogin,
  ValidationErrors,
  AnvilUser,
  getAuthSource,
  getCurrentUser,
  loginUser,
  wasSignedIn,
  getOAuthUrl,
} from '../services/authService';
import { afterLoginPath, authQuery, returnToExtension } from '../services/extensionBridge';

interface LoginPageProps {
  onNavigate: (path: string) => void;
}

const STAGE: Record<Mood, { lead: string; word: string }> = {
  idle: { lead: 'Welcome', word: 'BACK.' },
  bad: { lead: 'Hmm.', word: 'NOPE.' },
  good: { lead: 'You’re in.', word: 'LET’S GO.' },
};

export const LoginPage: React.FC<LoginPageProps> = ({ onNavigate }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [mood, setMood] = useState<Mood>('idle');

  const isExtensionSource = getAuthSource() === 'extension';
  const sourceSuffix = authQuery();
  const [signedInUser, setSignedInUser] = useState<AnvilUser | null>(null);

  // Already logged in here: go on without a password. For the extension, ask first which account to connect.
  useEffect(() => {
    if (!isExtensionSource && !wasSignedIn()) return;
    let active = true;
    getCurrentUser().then(
      (u) => {
        if (!active) return;
        if (isExtensionSource) setSignedInUser(u);
        else onNavigate(afterLoginPath());
      },
      () => undefined
    );
    return () => {
      active = false;
    };
  }, [isExtensionSource]);

  const handleContinue = async () => {
    setIsSubmitting(true);
    setNotice(null);
    try {
      if (!(await returnToExtension())) onNavigate('/account');
    } catch (err: any) {
      setNotice(err?.message || 'Could not connect the extension.');
      setMood('bad');
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setNotice(null);
    const nextErrors = validateLogin({ email, password });
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      setMood('bad');
      return;
    }

    setIsSubmitting(true);
    try {
      await loginUser(email, password);
      setMood('good');
      if (await returnToExtension()) return;
      setTimeout(() => onNavigate(afterLoginPath()), 900);
    } catch (err: any) {
      setNotice(err?.message || 'Login failed. Please check your credentials.');
      setMood('bad');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSocialClick = async (provider: 'google' | 'github') => {
    try {
      const { url } = await getOAuthUrl(provider);
      window.location.href = url;
    } catch (err: any) {
      setNotice(err?.message || `${provider} OAuth is not configured.`);
    }
  };

  return (
    <ForgeAuthLayout
      {...STAGE[mood]}
      mood={mood}
      headerPrompt="Don't have an ANVIL ID?"
      headerActionLabel="Create One"
      onHeaderAction={() => onNavigate(`/register${sourceSuffix}`)}
      onLogoClick={() => onNavigate('/')}
    >
      {signedInUser ? (
        <div className="space-y-4">
          <p className="text-sm text-[#A7A7A7]">
            Connect the ANVIL extension as{' '}
            <span className="text-[#F5F5F5] font-medium">{signedInUser.email}</span>{' '}
            <span className="font-mono text-[#FF6B5A]">({signedInUser.anvilId})</span>
          </p>
          {notice && <ForgeNotice>{notice}</ForgeNotice>}
          <ForgeButton type="button" onClick={handleContinue} disabled={isSubmitting}>
            <span>Continue</span>
            <ArrowRight className="w-4 h-4" />
          </ForgeButton>
          <button
            type="button"
            onClick={() => setSignedInUser(null)}
            disabled={isSubmitting}
            className="w-full h-12 rounded-2xl bg-[#1B1B1B] hover:bg-[#222222] border border-[#2A2A2A] text-[#F5F5F5] text-sm font-semibold transition-colors cursor-pointer"
          >
            Use Another Account
          </button>
        </div>
      ) : (
      <form onSubmit={handleSubmit} noValidate className="space-y-3.5" onInput={() => setMood('idle')}>
        <AuthInput
          id="login-email"
          className="!h-14 !rounded-2xl !text-base"
          type="email"
          label="Email Address"
          placeholder="Email Address"
          icon={Mail}
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
          }}
          error={errors.email}
        />

        <PasswordInput
          id="login-password"
          className="!h-14 !rounded-2xl !text-base"
          label="Password"
          placeholder="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={errors.password}
        />

        <div className="text-right text-sm">
          <button
            type="button"
            onClick={() => onNavigate(`/forgot-password${sourceSuffix}`)}
            className="text-[#FF6B5A] hover:text-[#FF7A6A] font-medium transition-colors cursor-pointer"
          >
            Forgot password?
          </button>
        </div>

        {notice && <ForgeNotice>{notice}</ForgeNotice>}

        <ForgeButton type="submit" disabled={isSubmitting}>
          <span>Log In</span>
          <ArrowRight className="w-4 h-4" />
        </ForgeButton>

        <SocialLogin onProviderClick={handleSocialClick} disabled={isSubmitting} />
      </form>
      )}
    </ForgeAuthLayout>
  );
};
