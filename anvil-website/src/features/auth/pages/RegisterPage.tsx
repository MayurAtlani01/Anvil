import React, { useState } from 'react';
import { User, Mail, ArrowRight } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout';
import { AuthInput } from '../components/AuthInput';
import { PasswordInput } from '../components/PasswordInput';
import { SocialLogin } from '../components/SocialLogin';
import {
  validateRegistration,
  ValidationErrors,
  getAuthSource,
  registerUser,
  getOAuthUrl,
} from '../services/authService';
import '../auth.css';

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

  const sourceSuffix = getAuthSource() === 'extension' ? '?source=extension' : '';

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

    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const user = await registerUser(fullName, email, password);
      setNotice(`ANVIL ID ${user.anvilId} created! Redirecting to Log In...`);
      setTimeout(() => onNavigate(`/login${sourceSuffix}`), 800);
    } catch (err: any) {
      setNotice(err?.message || 'Registration failed. Please try again.');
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
    <AuthLayout
      headlineTop="Create Your"
      headlineAccent="ANVIL ID."
      headerPrompt="Already have an ANVIL ID?"
      headerActionLabel="Log In"
      onHeaderAction={() => onNavigate(`/login${sourceSuffix}`)}
      onLogoClick={() => onNavigate('/')}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <AuthInput
          id="register-full-name"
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
          disabled={isSubmitting}
          className="w-full h-12 rounded-full bg-[#FF6B5A] hover:bg-[#FF7A6A] active:bg-[#FF5A48] text-[#111111] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <span>Create ANVIL ID</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        <SocialLogin onProviderClick={handleSocialClick} disabled={isSubmitting} />
      </form>
    </AuthLayout>
  );
};
