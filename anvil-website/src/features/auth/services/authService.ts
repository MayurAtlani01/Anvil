export interface RegisterFormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface LoginFormValues {
  email: string;
  password: string;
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
  is_current: boolean;
}

// Empty in development: requests go to the Vite proxy on this same origin (see vite.config.ts).
// "/" when the backend is deployed on the website's own address.
const API_SETTING = (import.meta.env.VITE_API_BASE_URL || '').trim();
const API_BASE = API_SETTING.replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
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

async function send(path: string, options: RequestInit): Promise<Response> {
  if (import.meta.env.PROD && !API_SETTING) {
    throw new ApiError('ANVIL ID is not available on this site yet.', 0);
  }
  const headers = new Headers(options.headers);
  // For a form, fetch sets the content type itself, including the boundary.
  if (!(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  try {
    return await fetch(`${API_BASE}${path}`, {
      ...options,
      credentials: 'include',
      headers,
    });
  } catch {
    throw new ApiError('Could not reach the ANVIL server. Please try again.', 0);
  }
}

let refreshing: Promise<boolean> | null = null;

/**
 * Renew the session cookies. Refresh tokens are single-use, so this runs once at a time per tab,
 * and a browser-wide lock keeps other tabs from spending the same token.
 */
function refreshSession(): Promise<boolean> {
  const renew = async () => {
    // Another tab may have renewed the cookies while this one waited for the lock.
    if ((await send('/api/auth/me', {})).ok) return true;
    return (await send('/api/auth/refresh', { method: 'POST', body: JSON.stringify({ platform: 'website' }) })).ok;
  };
  refreshing ??= (navigator.locks ? navigator.locks.request('anvil-refresh', renew) : renew())
    .then(Boolean)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Call the API with the ANVIL ID session, renewing it once if it has expired. */
export async function sessionFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const res = await send(path, options);
  return res.status === 401 && (await refreshSession()) ? send(path, options) : res;
}

function errorDetail(data: any, status: number): string {
  if (typeof data?.detail === 'string') return data.detail;
  if (Array.isArray(data?.detail)) {
    const messages = data.detail.map((e: { msg?: string }) => e.msg).filter(Boolean);
    if (messages.length) return messages.join('; ');
  }
  return `Request failed (${status})`;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, needsSession = false): Promise<T> {
  const res = await (needsSession ? sessionFetch : send)(path, options);
  if (res.status === 204) return null as T;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = errorDetail(data, res.status);
    throw new ApiError(needsSession && res.status === 401 ? 'Please log in to continue.' : detail, res.status);
  }
  return data as T;
}

export async function registerUser(fullName: string, email: string, password: string): Promise<AnvilUser> {
  return apiRequest<AnvilUser>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ full_name: fullName.trim(), email: email.trim(), password }),
  });
}

const SIGNED_IN_KEY = 'anvil-signed-in';

/**
 * Whether this browser signed in earlier. The session is in HttpOnly cookies that scripts cannot read, so this
 * only decides what to show first; it grants nothing.
 */
export function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberSignedIn(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN_KEY, '1');
    else localStorage.removeItem(SIGNED_IN_KEY);
  } catch {
    // Storage is blocked: the page shows "Log In", and the session itself still works.
  }
}

export async function loginUser(email: string, password: string): Promise<{ user: AnvilUser }> {
  const result = await apiRequest<{ user: AnvilUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim(),
      password,
      platform: 'website',
      device_info: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : 'Web Browser',
    }),
  });
  rememberSignedIn(true);
  return result;
}

export async function getCurrentUser(): Promise<AnvilUser> {
  try {
    const user = await apiRequest<AnvilUser>('/api/auth/me', {}, true);
    rememberSignedIn(true);
    return user;
  } catch (err) {
    // Only a refusal means signed out; the server may just be unreachable.
    if (err instanceof ApiError && err.status === 401) rememberSignedIn(false);
    throw err;
  }
}

export async function logoutUser(): Promise<void> {
  await apiRequest<void>('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
  rememberSignedIn(false);
}

export async function logoutAllSessions(): Promise<void> {
  await apiRequest<void>('/api/auth/logout-all', { method: 'POST' }, true);
  rememberSignedIn(false);
}

export async function listActiveSessions(): Promise<ActiveSession[]> {
  return apiRequest<ActiveSession[]>('/api/auth/sessions', {}, true);
}

export interface LibraryCounts {
  highlights: number;
  flashcards: number;
  notes: number;
}

export async function getLibraryCounts(): Promise<LibraryCounts> {
  const count = async (path: string) => (await apiRequest<unknown[]>(path, {}, true)).length;
  const [highlights, flashcards, notes] = await Promise.all(
    ['/api/annotations', '/api/flashcards', '/api/notes'].map(count)
  );
  return { highlights, flashcards, notes };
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
  return apiRequest(
    '/api/auth/authorize',
    { method: 'POST', body: JSON.stringify({ ...params, code_challenge_method: 'S256' }) },
    true
  );
}

export async function verifyEmail(token: string): Promise<void> {
  await apiRequest('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) });
}

export async function resendVerification(email: string): Promise<{ message: string }> {
  return apiRequest('/api/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email }) });
}

/** Read a one-time token from an emailed link (#token=...) and remove it from the address bar. */
export function takeTokenFromUrl(): string {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
  if (token) window.history.replaceState({}, '', window.location.pathname + window.location.search);
  return token;
}

export type OAuthProvider = 'google' | 'github';

const OAUTH_RETURN_KEY = 'anvil-oauth-return';

/** Leave for Google or GitHub. The request of the extension or the Studio is kept in this tab until we are back. */
export async function startOAuth(provider: OAuthProvider, query: string): Promise<void> {
  const { url } = await apiRequest<{ url: string }>(`/api/auth/oauth/${provider}/url`);
  try {
    sessionStorage.setItem(OAUTH_RETURN_KEY, query);
  } catch {
    // Storage is blocked: signing in still works, but ends on the account page.
  }
  window.location.href = url;
}

/** The query saved by startOAuth, removed once read. */
export function takeOAuthQuery(): string {
  try {
    const query = sessionStorage.getItem(OAUTH_RETURN_KEY) || '';
    sessionStorage.removeItem(OAUTH_RETURN_KEY);
    return query;
  } catch {
    return '';
  }
}

export async function finishOAuth(provider: OAuthProvider, code: string, state: string): Promise<void> {
  await apiRequest(`/api/auth/oauth/${provider}/callback`, {
    method: 'POST',
    body: JSON.stringify({ code, state, device_info: navigator.userAgent.slice(0, 120) }),
  });
  rememberSignedIn(true);
}
