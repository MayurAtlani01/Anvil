import React, { useState } from 'react';
import { User, Mail, ArrowRight } from 'lucide-react';
import { ForgeAuthLayout, ForgeButton, ForgeNotice, Mood, passwordMetal } from '../components/ForgeAuthLayout';
import { AuthInput } from '../components/AuthInput';
import { PasswordInput } from '../components/PasswordInput';
import { SocialLogin } from '../components/SocialLogin';
import {
  validateRegistration,
  ValidationErrors,
  loginUser,
  registerUser,
  getOAuthUrl,
} from '../services/authService';
import { afterLoginPath, authQuery, returnToExtension } from '../services/extensionBridge';

interface RegisterPageProps {
  onNavigate: (path: string) => void;
}

export const RegisterPage: React.FC<RegisterPageProps> = ({ onNavigate }) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [mood, setMood] = useState<Mood>('idle');
  const [anvilId, setAnvilId] = useState('');

  // The first name is hammered out in giant letters while it is typed.
  const firstName = fullName.trim().split(/\s+/)[0].slice(0, 12).toUpperCase();
  const stage = anvilId
    ? { lead: 'This is you.', word: anvilId }
    : mood === 'bad'
    ? { lead: 'Hmm.', word: 'NOPE.' }
    : firstName
    ? { lead: 'Nice to meet you,', word: `${firstName}.` }
    : { lead: 'Who’s', word: 'THIS?' };

  const sourceSuffix = authQuery();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setNotice(null);
    const nextErrors = validateRegistration({
      fullName,
      email,
      password,
      confirmPassword,
    });
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      setMood('bad');
      return;
    }

    setIsSubmitting(true);
    try {
      const user = await registerUser(fullName, email, password);
      setAnvilId(user.anvilId);
      setMood('good');
      setNotice('Your ANVIL ID is ready. Check your inbox to verify your email.');
      await loginUser(email, password);
      // Leave the new ID on screen long enough to be read.
      await new Promise((resolve) => setTimeout(resolve, 1800));
      if (await returnToExtension()) return;
      onNavigate(afterLoginPath());
    } catch (err: any) {
      setNotice(err?.message || 'Registration failed. Please try again.');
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
      {...stage}
      mood={mood}
      passwordStage={passwordMetal(password)}
      headerPrompt="Already have an ANVIL ID?"
      headerActionLabel="Log In"
      onHeaderAction={() => onNavigate(`/login${sourceSuffix}`)}
      onLogoClick={() => onNavigate('/')}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-3" onInput={() => setMood('idle')}>
        <AuthInput
          id="register-full-name"
          className="!h-14 !rounded-2xl !text-base"
          type="text"
          label="Full Name"
          placeholder="Full Name"
          icon={User}
          autoComplete="name"
          value={fullName}
          onChange={(e) => {
            setFullName(e.target.value);
            if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: undefined }));
          }}
          error={errors.fullName}
        />

        <AuthInput
          id="register-email"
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
          id="register-password"
          className="!h-14 !rounded-2xl !text-base"
          label="Password"
          placeholder="Password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={errors.password}
        />

        <PasswordInput
          id="register-confirm-password"
          className="!h-14 !rounded-2xl !text-base"
          label="Confirm Password"
          placeholder="Confirm Password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            if (errors.confirmPassword) {
              setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
            }
          }}
          error={errors.confirmPassword}
        />

        {notice && <ForgeNotice>{notice}</ForgeNotice>}

        <ForgeButton type="submit" disabled={isSubmitting}>
          <span>Create ANVIL ID</span>
          <ArrowRight className="w-4 h-4" />
        </ForgeButton>

        <SocialLogin onProviderClick={handleSocialClick} disabled={isSubmitting} />
      </form>
    </ForgeAuthLayout>
  );
};
