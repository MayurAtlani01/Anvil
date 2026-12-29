import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AnvilProfile, AuthSessionDeps, createAuthSession, isPublicRoute } from '@/background/authSession';
import type { AccessRecord, RefreshRecord } from '@/background/tokenVault';
import { resolveWebsiteUrl } from '@/config/endpoints';
import { pageUrl } from '@/config/pageUrl';
import { toUpload } from '@/services/api/apiClient';

const BACKEND = 'http://127.0.0.1:8000';
const REDIRECT = `https://${'a'.repeat(32)}.chromiumapp.org/anvil-auth`;
const USER: AnvilProfile = { id: 'u1', anvilId: 'ANV-ABCD1234', email: 'a@anvil.test', emailVerified: false };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const tokens = (n: number) => ({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 900, user: USER });

let refresh: RefreshRecord | null;
let access: AccessRecord | null;
let profile: AnvilProfile | null;
let switches: Array<string | null>;
let config: { backendUrl?: string; apiKey?: string };
let calls: Array<{ url: string; init: RequestInit; auth?: string }>;
let respond: (path: string, auth: string | undefined, init: RequestInit) => Response | Promise<Response>;
let launchWebAuthFlow: ReturnType<typeof vi.fn>;

function build() {
  const deps: AuthSessionDeps = {
    vault: {
      getRefresh: async () => refresh,
      setRefresh: async (r) => void (refresh = r),
      getAccess: async () => access,
      setAccess: async (a) => void (access = a),
      clear: async () => void (refresh = access = null),
    },
    getConfig: async () => config,
    setProfile: async (p) => void (profile = p),
    switchData: async (id) => void switches.push(id),
    getRedirectUrl: () => REDIRECT,
    launchWebAuthFlow: launchWebAuthFlow as unknown as AuthSessionDeps['launchWebAuthFlow'],
    fetch: (async (input: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
      calls.push({ url: input, init, auth });
      return respond(new URL(input).pathname, auth, init);
    }) as unknown as typeof fetch,
    now: () => 1_000_000,
  };
  return createAuthSession(deps);
}

const callsTo = (path: string) => calls.filter((c) => new URL(c.url).pathname === path);

beforeEach(() => {
  refresh = { refreshToken: 'refresh-0', backendUrl: BACKEND };
  access = { accessToken: 'access-0', expiresAt: 1_000_000 + 600_000 };
  profile = USER;
  switches = [];
  config = {};
  calls = [];
  respond = () => json([]);
  launchWebAuthFlow = vi.fn();
});

describe('API requests', () => {
  it('attaches the access token', async () => {
    const result = await build().request('/api/annotations?url=x');
    expect(result).toEqual({ success: true, data: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toBe('Bearer access-0');
    expect(calls[0].init.credentials).toBe('omit');
  });

  it('does not call a protected endpoint when signed out', async () => {
    refresh = access = null;
    expect(await build().request('/api/annotations')).toMatchObject({ success: false, reason: 'signed_out' });
    expect(calls).toHaveLength(0);
  });

  it('allows public routes when signed out, without credentials', async () => {
    refresh = access = null;
    expect((await build().request('/api/exam/pyqs')).success).toBe(true);
    expect(calls[0].auth).toBeUndefined();
  });

  it('never uses the AI provider key as a Bearer token', async () => {
    refresh = access = null;
    config = { apiKey: 'provider-key' };
    const session = build();
    await session.request('/api/summarize', { method: 'POST', body: '{}' });
    await session.request('/api/exam/pyqs');
    const headers = calls.map((c) => c.init.headers as Record<string, string>);
    expect(headers[0]['X-API-Key']).toBe('provider-key');
    expect(headers[1]['X-API-Key']).toBeUndefined();
    expect(headers.every((h) => !h.Authorization)).toBe(true);
  });

  it.each(['/api/auth/token', '/api/auth/refresh', '/api/x/../auth/refresh', 'https://evil.example/api/notes', '//evil.example/api/notes', '/docs'])(
    'refuses to relay %s',
    async (path) => {
      expect(await build().request(path)).toMatchObject({ success: false, reason: 'forbidden_path' });
      expect(calls).toHaveLength(0);
    }
  );

  it('does not send tokens to a different backend', async () => {
    config = { backendUrl: 'https://other.example' };
    expect(await build().request('/api/notes')).toMatchObject({ reason: 'signed_out' });
    await build().request('/api/exam/pyqs');
    expect(calls.every((c) => !c.auth)).toBe(true);
  });

  it('sends an uploaded file as a form, byte for byte', async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    const upload = await toUpload(new File([bytes], 'paper.pdf', { type: 'application/pdf' }), { targetRole: 'Dev' });
    await build().request('/api/interview/resume/upload', { method: 'POST', upload });
    const form = calls[0].init.body as FormData;
    const file = form.get('file') as File;
    expect([file.name, file.type, form.get('targetRole')]).toEqual(['paper.pdf', 'application/pdf', 'Dev']);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    expect(calls[0].auth).toBe('Bearer access-0');
    expect((calls[0].init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('sends a large file straight to storage, without the token', async () => {
    const big = { name: 'paper.pdf', type: 'application/pdf', base64: btoa('x'.repeat(5 * 1024 * 1024)) };
    const path = '/api/exam/pyq-patterns/extract-pdf';
    respond = (p) =>
      json(p === '/api/uploads/transient' ? { uploadKey: 'u1/transient/k.pdf', url: 'https://api.cloudinary.com/v1_1/d/raw/upload', fields: { signature: 's' } } : {});
    expect((await build().request(path, { method: 'POST', upload: big })).success).toBe(true);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/api/uploads/transient', '/v1_1/d/raw/upload', path]);
    expect(calls.map((c) => c.auth)).toEqual(['Bearer access-0', undefined, 'Bearer access-0']);
    const form = calls[2].init.body as FormData;
    expect([form.get('file'), form.get('upload_key')]).toEqual([null, 'u1/transient/k.pdf']);

    calls = [];
    refresh = access = null;
    respond = () => new Response('too large', { status: 413 });
    const result = await build().request(path, { method: 'POST', upload: big });
    expect(calls).toHaveLength(1);
    expect(result).toMatchObject({ success: false, status: 413, error: expect.stringContaining('Sign in') });
  });

  it('allows the exam AI helpers when signed out', async () => {
    refresh = access = null;
    for (const path of ['revision-notes/generate', 'quiz/generate', 'formulas/read', 'pyq-patterns/analyze', 'pyq-patterns/extract-pdf?source_doc_id=1']) {
      expect((await build().request(`/api/exam/${path}`, { method: 'POST', body: '{}' })).success).toBe(true);
    }
    expect((await build().request('/api/exam/revision-notes', { method: 'POST', body: '{}' })).success).toBe(false);
  });

  it('sends a failed write only once', async () => {
    respond = () => json({ detail: 'boom' }, 500);
    const result = await build().request('/api/notes', { method: 'POST', body: '{}' });
    expect(result).toMatchObject({ success: false, reason: 'http', status: 500, error: 'boom' });
    expect(calls).toHaveLength(1);
  });
});

describe('token refresh', () => {
  const backend = () => {
    let n = 0;
    respond = async (path, auth) => {
      if (path === '/api/auth/refresh') {
        await new Promise((r) => setTimeout(r, 5));
        return json(tokens(++n));
      }
      return auth === `Bearer access-${n}` && n > 0 ? json(['ok']) : json({ detail: 'expired' }, 401);
    };
  };

  it('refreshes an expired token once for many parallel requests', async () => {
    backend();
    access!.expiresAt = 0;
    const session = build();
    const results = await Promise.all(Array.from({ length: 6 }, () => session.request('/api/notes')));
    expect(results.every((r) => r.success)).toBe(true);
    expect(callsTo('/api/auth/refresh')).toHaveLength(1);
    expect(callsTo('/api/notes')).toHaveLength(6);
    expect(refresh!.refreshToken).toBe('refresh-1');
  });

  it('recovers from parallel 401s with a single refresh', async () => {
    backend();
    const session = build();
    const results = await Promise.all(Array.from({ length: 4 }, () => session.request('/api/notes')));
    expect(results.every((r) => r.success)).toBe(true);
    expect(callsTo('/api/auth/refresh')).toHaveLength(1);
  });

  it('retries once at most', async () => {
    respond = (path) => (path === '/api/auth/refresh' ? json(tokens(1)) : json({ detail: 'no' }, 401));
    expect(await build().request('/api/notes')).toMatchObject({ reason: 'http', status: 401 });
    expect(callsTo('/api/notes')).toHaveLength(2);
  });

  it('ends the session when the refresh token is revoked, without an anonymous retry', async () => {
    respond = () => json({ detail: 'revoked' }, 401);
    expect(await build().request('/api/notes')).toMatchObject({ success: false, reason: 'session_expired' });
    expect([refresh, access, profile]).toEqual([null, null, null]);
    expect(switches).toEqual([]); // the same person usually signs in again
    expect(callsTo('/api/notes').every((c) => c.auth)).toBe(true);
  });

  it('keeps the session when the backend is unreachable', async () => {
    access!.expiresAt = 0;
    respond = () => Promise.reject(new TypeError('Failed to fetch'));
    expect(await build().request('/api/notes')).toMatchObject({ reason: 'network' });
    expect(refresh!.refreshToken).toBe('refresh-0');
    expect(profile).toEqual(USER);
  });

  it('does not restore a session the user signed out of during a refresh', async () => {
    backend();
    access!.expiresAt = 0;
    const session = build();
    const pending = session.request('/api/notes');
    await new Promise((r) => setTimeout(r, 1));
    await session.signOut();
    expect(await pending).toMatchObject({ success: false });
    expect([refresh, access, profile]).toEqual([null, null, null]);
  });
});

describe('sign-in', () => {
  const callback = (edit: (url: URL) => void = () => {}) =>
    launchWebAuthFlow.mockImplementation(async (href: string) => {
      const url = new URL(REDIRECT);
      url.searchParams.set('code', 'the-code');
      url.searchParams.set('state', new URL(href).searchParams.get('state')!);
      edit(url);
      return url.href;
    });

  beforeEach(() => {
    refresh = access = profile = null;
    respond = () => json(tokens(1));
  });

  it('runs PKCE through the website and keeps secrets out of the URL', async () => {
    callback();
    expect(await build().signIn()).toEqual({ ok: true, profile: USER });

    const opened = new URL(launchWebAuthFlow.mock.calls[0][0]);
    expect(opened.origin + opened.pathname).toBe('http://localhost:3000/login');
    expect(opened.searchParams.get('source')).toBe('extension');
    const body = JSON.parse(calls[0].init.body as string);
    expect(body).toMatchObject({ code: 'the-code', redirect_uri: REDIRECT, client_id: 'anvil-chrome-extension' });
    expect(opened.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(body.code_verifier).digest('base64url')
    );
    expect(opened.href).not.toContain(body.code_verifier);
    expect(refresh).toEqual({ refreshToken: 'refresh-1', backendUrl: BACKEND });
    expect(JSON.stringify(profile)).not.toMatch(/access-|refresh-/);
  });

  it.each<[string, (url: URL) => void]>([
    ['a wrong state', (u) => u.searchParams.set('state', 'attacker')],
    ['a missing code', (u) => u.searchParams.delete('code')],
    ['another redirect host', (u) => void (u.hostname = 'evil.example')],
  ])('rejects %s', async (_name, edit) => {
    callback(edit);
    expect((await build().signIn()).ok).toBe(false);
    expect(calls).toHaveLength(0);
    expect(refresh).toBeNull();
  });

  it('reports cancellation and allows another attempt', async () => {
    launchWebAuthFlow.mockRejectedValueOnce(new Error('The user did not approve access.'));
    const session = build();
    expect(await session.signIn()).toEqual({ ok: false, error: 'The user did not approve access.' });
    callback();
    expect((await session.signIn()).ok).toBe(true);
  });

  it('opens one window for repeated clicks', async () => {
    callback();
    const session = build();
    await Promise.all([session.signIn(), session.signIn()]);
    expect(launchWebAuthFlow).toHaveBeenCalledTimes(1);
  });
});

it('signs out locally even when the backend is unreachable', async () => {
  respond = () => Promise.reject(new TypeError('offline'));
  await build().signOut();
  expect([refresh, access, profile]).toEqual([null, null, null]);
  expect(switches).toEqual([null]);
  expect(JSON.parse(callsTo('/api/auth/logout')[0].init.body as string)).toEqual({ refresh_token: 'refresh-0' });
});

it('classifies public and private routes', () => {
  expect(isPublicRoute('/api/interview/questions', 'GET')).toBe(true);
  expect(isPublicRoute('/api/interview/questions', 'POST')).toBe(false);
  for (const path of ['/api/notes', '/api/exam/revision-notes', '/api/exam/pyqs/my', '/api/exam/bookmarks', '/api/interview/sessions', '/api/auth/me']) {
    expect(isPublicRoute(path, 'GET'), path).toBe(false);
  }
});

it('pairs a local backend with the local website', () => {
  expect(resolveWebsiteUrl({})).toBe('http://localhost:3000');
  expect(resolveWebsiteUrl({ backendUrl: 'https://api.example.com' })).toBe('https://anvil-nine-taupe.vercel.app');
});

it('drops one-time secrets in fragments from saved page addresses', () => {
  expect(pageUrl('http://localhost:3000/reset-password#token=abc')).toBe('http://localhost:3000/reset-password');
  expect(pageUrl('https://a.example/book?p=2')).toBe('https://a.example/book?p=2');
  expect(pageUrl('https://a.example/#/chapter/2')).toBe('https://a.example/#/chapter/2');
});
