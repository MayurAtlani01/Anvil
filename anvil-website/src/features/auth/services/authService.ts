export interface RegisterFormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface LoginFormValues {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface ValidationErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export interface AnvilUser {
  id: string;
  anvilId: string;
  email: string;
  fullName?: string;
  isActive: boolean;
  emailVerified: boolean;
  createdAt: string;
}

export interface ActiveSession {
  id: string;
  platform: string;
  device_info?: string;
  created_at: string;
  expires_at: string;
}

const API_BASE = ((import.meta as any).env?.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | undefined {
  const trimmed = email.trim();
  if (!trimmed) return 'Email address is required.';
  if (!EMAIL_REGEX.test(trimmed)) return 'Please enter a valid email address.';
  return undefined;
}

export function validatePasswordStrength(password: string): string | undefined {
  if (!password) return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  return undefined;
}

export function validateRegistration(values: RegisterFormValues): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!values.fullName.trim()) errors.fullName = 'Full name is required.';
  const emailErr = validateEmail(values.email);
  if (emailErr) errors.email = emailErr;
  const passwordErr = validatePasswordStrength(values.password);
  if (passwordErr) errors.password = passwordErr;
  if (!values.confirmPassword) {
    errors.confirmPassword = 'Please confirm your password.';
  } else if (values.password !== values.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return errors;
}

export function validateLogin(values: LoginFormValues): ValidationErrors {
  const errors: ValidationErrors = {};
  const emailErr = validateEmail(values.email);
  if (emailErr) errors.email = emailErr;
  if (!values.password) errors.password = 'Password is required.';
  return errors;
}

export function getAuthSource(): 'extension' | 'web' {
  if (typeof window === 'undefined') return 'web';
  const params = new URLSearchParams(window.location.search);
  return params.get('source') === 'extension' ? 'extension' : 'web';
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    },
  });

  if (res.status === 204) return null as T;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function registerUser(fullName: string, email: string, password: string): Promise<AnvilUser> {
  return apiRequest<AnvilUser>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ full_name: fullName.trim(), email: email.trim(), password }),
  });
}

export async function loginUser(email: string, password: string): Promise<{ user: AnvilUser }> {
  return apiRequest<{ user: AnvilUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim(),
      password,
      platform: 'website',
      device_info: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : 'Web Browser',
    }),
  });
}

export async function getCurrentUser(): Promise<AnvilUser> {
  return apiRequest<AnvilUser>('/api/auth/me');
}

export async function logoutUser(): Promise<void> {
  await apiRequest<void>('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
}

export async function logoutAllSessions(): Promise<void> {
  await apiRequest<void>('/api/auth/logout-all', { method: 'POST' });
}

export async function listActiveSessions(): Promise<ActiveSession[]> {
  return apiRequest<ActiveSession[]>('/api/auth/sessions');
}

export async function forgotPassword(email: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim() }),
  });
}

export async function resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, new_password: newPassword }),
  });
}

export async function authorizeExtension(params: {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  state: string;
}): Promise<{ code: string; state: string; redirect_uri: string }> {
  return apiRequest('/api/auth/authorize', {
    method: 'POST',
    body: JSON.stringify({ ...params, code_challenge_method: 'S256' }),
  });
}

export async function getOAuthUrl(provider: 'google' | 'github'): Promise<{ url: string; state: string }> {
  return apiRequest<{ url: string; state: string }>(`/api/auth/oauth/${provider}/url`);
}
