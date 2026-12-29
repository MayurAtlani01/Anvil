/**
 * The extension's ANVIL ID session. Runs only in the background service worker, which is the single
 * place that holds tokens, refreshes them and calls the backend.
 */
import { EndpointConfig, resolveBackendUrl, resolveWebsiteUrl } from '@/config/endpoints';
import { codeChallengeFor, randomToken } from './pkce';
import type { TokenVault } from './tokenVault';

export interface AnvilProfile {
  id: string;
  anvilId: string;
  email: string;
  fullName?: string;
  emailVerified: boolean;
}

export type ApiFailure = 'signed_out' | 'session_expired' | 'forbidden_path' | 'http' | 'network';

export type ApiResult =
  | { success: true; data: unknown }
  | { success: false; reason: ApiFailure; status?: number; error: string };

/** A file from an extension page. Messages are JSON, so its bytes travel as base64. */
export interface ApiUpload {
  name: string;
  type: string;
  base64: string;
  /** Other form fields sent with the file. */
  fields?: Record<string, string>;
}

export interface ApiRequest {
  method?: string;
  body?: string;
  /** Sent as multipart/form-data under the field `file`, instead of `body`. */
  upload?: ApiUpload;
}

export interface SignInResult {
  ok: boolean;
  profile?: AnvilProfile;
  error?: string;
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: AnvilProfile;
}

export interface AuthSessionDeps {
  vault: TokenVault;
  getConfig(): Promise<EndpointConfig>;
  /** Non-secret profile shown by the UI. null = signed out. */
  setProfile(profile: AnvilProfile | null): Promise<void>;
  /** Brings in the study data of this account. null = nobody's, after signing out. */
  switchData(accountId: string | null): Promise<void>;
  getRedirectUrl(): string;
  launchWebAuthFlow(url: string): Promise<string | undefined>;
  fetch: typeof fetch;
  now(): number;
}

const CLIENT_ID = 'anvil-chrome-extension';
/** Refresh slightly early so a token does not expire in flight. */
const EXPIRY_MARGIN_MS = 30_000;

const AI_ROUTES =
  /^\/api\/(summarize|explain|translate|flashcards\/generate|interview\/evaluate|exam\/(revision-notes|quiz)\/generate|exam\/formulas\/read|exam\/pyq-patterns\/(analyze|extract-pdf))$/;
const LIBRARY_ROUTES = /^\/api\/(exam\/(?!revision-notes|bookmarks|[^/]+\/my$)|interview\/(questions|rounds|categories)$)/;

/** Routes that work without an account. Everything else needs a session. */
export function isPublicRoute(pathname: string, method: string): boolean {
  return AI_ROUTES.test(pathname) || (method === 'GET' && LIBRARY_ROUTES.test(pathname));
}

function toFormData(upload: ApiUpload): FormData {
  const bytes = Uint8Array.from(atob(upload.base64), (char) => char.charCodeAt(0));
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: upload.type }), upload.name);
  for (const [name, value] of Object.entries(upload.fields ?? {})) form.append(name, value);
  return form;
}

/** Larger files do not fit in one request to the backend's hosting. */
const DIRECT_LIMIT_BYTES = 4 * 1024 * 1024;

/** Thrown when the backend definitively ends the session, as opposed to being unreachable. */
class SessionExpiredError extends Error {}

export function createAuthSession(deps: AuthSessionDeps) {
  let refreshing: Promise<string> | null = null;
  let signingIn: Promise<SignInResult> | null = null;

  async function post(url: string, body: unknown): Promise<Response> {
    return deps.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
    });
  }

  async function saveTokens(tokens: TokenResponse, backendUrl: string): Promise<void> {
    await deps.vault.setRefresh({ refreshToken: tokens.refresh_token, backendUrl });
    await deps.vault.setAccess({
      accessToken: tokens.access_token,
      expiresAt: deps.now() + tokens.expires_in * 1000,
    });
    // Before the profile: pages load data as soon as they see who is signed in.
    await deps.switchData(tokens.user.id);
    await deps.setProfile(tokens.user);
  }

  async function endLocalSession(): Promise<void> {
    await deps.vault.clear();
    await deps.setProfile(null);
  }

  async function rotate(): Promise<string> {
    const session = await deps.vault.getRefresh();
    if (!session) throw new SessionExpiredError('Not signed in.');

    const res = await post(`${session.backendUrl}/api/auth/refresh`, {
      refresh_token: session.refreshToken,
      platform: 'extension',
    });

    // The user may have signed out, or in again, while this request was in flight.
    const current = await deps.vault.getRefresh();
    if (current?.refreshToken !== session.refreshToken) throw new SessionExpiredError('Session changed.');

    if (res.status === 401) {
      await endLocalSession();
      throw new SessionExpiredError('Your session has ended. Please sign in again.');
    }
    if (!res.ok) throw new Error(`Session refresh failed (${res.status}).`);

    const tokens = (await res.json()) as TokenResponse;
    await saveTokens(tokens, session.backendUrl);
    return tokens.access_token;
  }

  /** Refresh tokens are single-use, so parallel callers must share one rotation. */
  function refresh(): Promise<string> {
    refreshing ??= rotate().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function validAccessToken(): Promise<string> {
    if (refreshing) return refreshing;
    const access = await deps.vault.getAccess();
    if (access && access.expiresAt - EXPIRY_MARGIN_MS > deps.now()) return access.accessToken;
    return refresh();
  }

  /** After a 401, reuse a token another request has already renewed. */
  async function tokenAfterRejection(rejected: string): Promise<string> {
    const access = await deps.vault.getAccess();
    return access && access.accessToken !== rejected ? access.accessToken : refresh();
  }

  /**
   * The form for a file. A large one goes straight to storage with a signed ticket, and the form then
   * holds its key; the backend deletes that copy as soon as it has read it.
   */
  async function uploadForm(upload: ApiUpload, backendUrl: string, token?: string): Promise<FormData> {
    const form = toFormData(upload);
    const file = form.get('file') as File;
    if (!token || file.size <= DIRECT_LIMIT_BYTES) return form;

    const askTicket = (bearer: string) =>
      deps.fetch(`${backendUrl}/api/uploads/transient`, {
        method: 'POST',
        credentials: 'omit',
        headers: { Authorization: `Bearer ${bearer}` },
      });
    let res = await askTicket(token);
    if (res.status === 401) res = await askTicket(await tokenAfterRejection(token));
    if (!res.ok) throw new Error(`The file could not be uploaded (${res.status}).`);
    const ticket = (await res.json()) as { uploadKey: string | null; url: string | null; fields: Record<string, string> };
    if (!ticket.url || !ticket.uploadKey) return form;

    const direct = new FormData();
    for (const [name, value] of Object.entries(ticket.fields)) direct.append(name, value);
    direct.append('file', file);
    const stored = await deps.fetch(ticket.url, { method: 'POST', body: direct, credentials: 'omit' });
    if (!stored.ok) throw new Error(`The file could not be uploaded (${stored.status}).`);

    form.delete('file');
    form.append('upload_key', ticket.uploadKey);
    form.append('upload_name', upload.name);
    return form;
  }

  async function request(path: string, options: ApiRequest = {}): Promise<ApiResult> {
    try {
      const config = await deps.getConfig();
      const backendUrl = resolveBackendUrl(config);
      const url = new URL(path, `${backendUrl}/`);
      const method = (options.method || 'GET').toUpperCase();

      // Token endpoints are never proxied, so no caller can obtain tokens through this relay.
      const isApi = url.origin === new URL(backendUrl).origin && url.pathname.startsWith('/api/');
      if (!isApi || (url.pathname.startsWith('/api/auth/') && url.pathname !== '/api/auth/me')) {
        return { success: false, reason: 'forbidden_path', error: 'This path cannot be requested.' };
      }

      const session = await deps.vault.getRefresh();
      const signedIn = session?.backendUrl === backendUrl;
      if (!signedIn && !isPublicRoute(url.pathname, method)) {
        return { success: false, reason: 'signed_out', error: 'Sign in with your ANVIL ID.' };
      }

      const token = signedIn ? await validAccessToken() : undefined;
      const body = options.upload ? await uploadForm(options.upload, backendUrl, token) : options.body;
      const send = (token?: string) =>
        deps.fetch(url.href, {
          method,
          body,
          credentials: 'omit',
          headers: {
            // For a form, fetch sets the content type itself, including the boundary.
            ...(options.upload ? {} : { 'Content-Type': 'application/json' }),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            // The optional AI provider key is not an identity and is never used as a Bearer token.
            ...(config.apiKey && AI_ROUTES.test(url.pathname) ? { 'X-API-Key': config.apiKey } : {}),
          },
        });

      let res = await send(token);
      if (res.status === 401 && token) {
        // The backend rejected the request before acting on it, so one retry cannot duplicate work.
        res = await send(await tokenAfterRejection(token));
      }

      if (!res.ok) {
        const detail = await res.json().then((b) => b?.detail, () => undefined);
        const fallback =
          res.status === 413
            ? `This file is too large${signedIn ? '.' : '. Sign in with your ANVIL ID to use larger files.'}`
            : `Request failed (${res.status}).`;
        return {
          success: false,
          reason: 'http',
          status: res.status,
          error: typeof detail === 'string' ? detail : fallback,
        };
      }
      return { success: true, data: res.status === 204 ? null : await res.json() };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      return { success: false, reason: err instanceof SessionExpiredError ? 'session_expired' : 'network', error: message };
    }
  }

  async function runSignIn(route: '/login' | '/register'): Promise<SignInResult> {
    const config = await deps.getConfig();
    const backendUrl = resolveBackendUrl(config);
    const verifier = randomToken();
    const state = randomToken(16);
    const redirectUri = deps.getRedirectUrl();

    const authUrl = new URL(route, resolveWebsiteUrl(config));
    authUrl.search = new URLSearchParams({
      source: 'extension',
      client_id: CLIENT_ID,
      redirect_uri: redirectUri,
      code_challenge: await codeChallengeFor(verifier),
      code_challenge_method: 'S256',
      state,
    }).toString();

    const callback = await deps.launchWebAuthFlow(authUrl.href);
    if (!callback) return { ok: false, error: 'Sign-in was cancelled.' };

    const returned = new URL(callback);
    const code = returned.searchParams.get('code');
    if (!callback.startsWith(redirectUri) || !code || returned.searchParams.get('state') !== state) {
      return { ok: false, error: 'The sign-in response could not be verified. Please try again.' };
    }

    const res = await post(`${backendUrl}/api/auth/token`, {
      code,
      code_verifier: verifier,
      client_id: CLIENT_ID,
      redirect_uri: redirectUri,
    });
    if (!res.ok) return { ok: false, error: 'Sign-in could not be completed. Please try again.' };

    const previous = await deps.vault.getRefresh();
    const tokens = (await res.json()) as TokenResponse;
    await saveTokens(tokens, backendUrl);
    if (previous) await revoke(previous.backendUrl, previous.refreshToken);
    return { ok: true, profile: tokens.user };
  }

  function signIn(route: '/login' | '/register' = '/login'): Promise<SignInResult> {
    signingIn ??= runSignIn(route)
      .catch((err): SignInResult => ({ ok: false, error: err instanceof Error ? err.message : 'Sign-in failed.' }))
      .finally(() => {
        signingIn = null;
      });
    return signingIn;
  }

  async function revoke(backendUrl: string, refreshToken: string): Promise<void> {
    await post(`${backendUrl}/api/auth/logout`, { refresh_token: refreshToken }).catch(() => undefined);
  }

  /** Always signs out locally, even when the backend is unreachable. */
  async function signOut(): Promise<void> {
    const session = await deps.vault.getRefresh();
    await endLocalSession();
    // Not when a session merely expires: the same person usually signs in again.
    await deps.switchData(null);
    if (session) await revoke(session.backendUrl, session.refreshToken);
  }

  async function isSignedIn(): Promise<boolean> {
    const session = await deps.vault.getRefresh();
    return session?.backendUrl === resolveBackendUrl(await deps.getConfig());
  }

  return { request, signIn, signOut, isSignedIn };
}
