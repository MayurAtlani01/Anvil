import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { afterLoginPath, authQuery } from '@/features/auth/services/extensionBridge';
import { getWorkspaceId, setWorkspaceId, studioApi } from '@/studio/services/studioApi';

let calls: Array<{ path: string; headers: Headers; init: RequestInit }>;
let respond: (path: string) => Response;
const saved = new Map<string, string>();

function openPage(search: string) {
  vi.stubGlobal('window', {
    location: { search, pathname: '/login' },
    localStorage: {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => void saved.set(k, v),
      removeItem: (k: string) => void saved.delete(k),
    },
  });
}

beforeEach(() => {
  saved.clear();
  calls = [];
  respond = () => new Response('[]');
  openPage('');
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push({ path, init, headers: new Headers(init.headers) });
    return respond(path);
  });
});
afterEach(() => vi.unstubAllGlobals());

it('returns to the Studio after signing in, and never to another site', () => {
  const next = (value: string) => {
    openPage(`?${new URLSearchParams({ next: value })}`);
    return afterLoginPath();
  };
  expect(next('/studio?section=history')).toBe('/studio?section=history');
  for (const bad of ['https://evil.example', '//evil.example', '/studio.evil', '/studio/../x', 'javascript:alert(1)', '']) {
    expect(next(bad)).toBe('/account');
  }
  openPage('?next=%2Fstudio');
  expect(authQuery()).toBe('?next=%2Fstudio');
});

it('uses the cookie session and sends no token from the page', async () => {
  setWorkspaceId('ws_12345678');
  await studioApi.listSubjects();
  expect(calls[0].init.credentials).toBe('include');
  expect(calls[0].headers.get('X-Anvil-Workspace-Id')).toBe('ws_12345678');
  expect(calls[0].headers.has('Authorization')).toBe(false);
  expect([...saved.keys()]).toEqual(['anvil_studio_workspace_id']);
});

it('renews an expired session once and repeats the request', async () => {
  let renewed = false;
  respond = (path) => {
    if (path === '/api/auth/refresh') renewed = true;
    return new Response('[]', { status: renewed ? 200 : 401 });
  };
  expect(await studioApi.listSubjects()).toEqual([]);
  expect(calls.map((c) => c.path)).toEqual(['/api/studio/subjects', '/api/auth/me', '/api/auth/refresh', '/api/studio/subjects']);
});

it('lets the browser set the content type of an upload', async () => {
  await studioApi.uploadHandwrittenAnswerSheet('a1', new File(['x'], 'sheet.pdf'));
  expect(calls[0].headers.has('Content-Type')).toBe(false);
  expect(getWorkspaceId()).toBe('');
});
