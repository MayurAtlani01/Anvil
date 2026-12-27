import React, { useState } from 'react';
import { Mail, ArrowRight } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout';
import { AuthInput } from '../components/AuthInput';
import { PasswordInput } from '../components/PasswordInput';
import { SocialLogin } from '../components/SocialLogin';
import {
  validateLogin,
  ValidationErrors,
  getAuthSource,
  loginUser,
  authorizeExtension,
  getOAuthUrl,
} from '../services/authService';
import '../auth.css';

interface LoginPageProps {
  onNavigate: (path: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onNavigate }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const isExtensionSource = getAuthSource() === 'extension';
  const sourceSuffix = isExtensionSource ? '?source=extension' : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setNotice(null);
    const nextErrors = validateLogin({ email, password, rememberMe });
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const { user } = await loginUser(email, password);
      const params = new URLSearchParams(window.location.search);
      const redirectUri = params.get('redirect_uri');
      const codeChallenge = params.get('code_challenge');
      const state = params.get('state');
      const clientId = params.get('client_id') || 'anvil-chrome-extension';

      if (isExtensionSource && redirectUri && codeChallenge && state) {
        const auth = await authorizeExtension({
          client_id: clientId,
          redirect_uri: redirectUri,
          code_challenge: codeChallenge,
          state,
        });
        const sep = redirectUri.includes('?') ? '&' : '?';
        window.location.href = `${redirectUri}${sep}code=${encodeURIComponent(auth.code)}&state=${encodeURIComponent(auth.state)}`;
        return;
      }

      setNotice(`Signed in as ${user.anvilId}. Redirecting to your ANVIL ID...`);
      setTimeout(() => onNavigate('/account'), 500);
    } catch (err: any) {
      setNotice(err?.message || 'Login failed. Please check your credentials.');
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
      headlineTop="Log In to Your"
      headlineAccent="ANVIL ID."
      headerPrompt="Don't have an ANVIL ID?"
      headerActionLabel="Create One"
      onHeaderAction={() => onNavigate(`/register${sourceSuffix}`)}
      onLogoClick={() => onNavigate('/')}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <AuthInput
          id="login-email"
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

        <div className="flex items-center justify-between px-1 pt-0.5 text-xs sm:text-sm">
          <label className="inline-flex items-center gap-2 text-[#F5F5F5] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 rounded border border-[#2A2A2A] bg-[#1B1B1B] accent-[#FF6B5A] cursor-pointer"
            />
            <span>Remember me</span>
          </label>

          <button
            type="button"
            onClick={() => onNavigate(`/forgot-password${sourceSuffix}`)}
            className="text-[#FF6B5A] hover:text-[#FF7A6A] font-medium transition-colors cursor-pointer"
          >
            Forgot Password?
          </button>
        </div>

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
          <span>Log In</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        <SocialLogin onProviderClick={handleSocialClick} disabled={isSubmitting} />
      </form>
    </AuthLayout>
  );
};
