/**
 * Hand-off between the website and the Chrome extension.
 *
 * Only a short-lived, single-use, PKCE-bound code ever appears in a URL. Tokens never do.
 */
import { authorizeExtension } from './authService';

/** Where to go after signing in. Only pages of this site are accepted, never an outside address. */
export function afterLoginPath(): string {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  return /^\/studio(\?|$)/.test(next) ? next : '/account';
}

/** Query string to keep while moving between auth pages, so the extension's or the Studio's request survives. */
export function authQuery(): string {
  const { search } = window.location;
  const fromExtension = new URLSearchParams(search).get('source') === 'extension';
  return fromExtension || afterLoginPath() !== '/account' ? search : '';
}

/** If this page was opened by the extension, send the user back to it. Returns false otherwise. */
export async function returnToExtension(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search);
  const [redirectUri, challenge, state] = ['redirect_uri', 'code_challenge', 'state'].map((k) => params.get(k));
  if (params.get('source') !== 'extension' || !redirectUri || !challenge || !state) return false;

  const granted = await authorizeExtension({
    client_id: params.get('client_id') || '',
    redirect_uri: redirectUri,
    code_challenge: challenge,
    state,
  });
  // The API has checked redirect_uri against its extension allowlist.
  const target = new URL(granted.redirect_uri);
  target.searchParams.set('code', granted.code);
  target.searchParams.set('state', granted.state);
  window.location.replace(target.href);
  return true;
}

export interface ExtensionStatus {
  installed: boolean;
  signedIn: boolean;
  anvilId?: string;
}

const EXTENSION_ID = (import.meta.env.VITE_ANVIL_EXTENSION_ID || '').trim();

function sendToExtension<T>(message: { type: string }, timeoutMs?: number): Promise<T | null> {
  const runtime = (window as any).chrome?.runtime;
  if (!EXTENSION_ID || !runtime?.sendMessage) return Promise.resolve(null);
  return new Promise((resolve) => {
    if (timeoutMs) window.setTimeout(() => resolve(null), timeoutMs);
    try {
      runtime.sendMessage(EXTENSION_ID, message, (response: T | undefined) => {
        resolve(runtime.lastError ? null : response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

/** null when the extension is not installed, not configured, or not reachable. */
export function getExtensionStatus(): Promise<ExtensionStatus | null> {
  return sendToExtension<ExtensionStatus>({ type: 'ANVIL_EXTENSION_STATUS' }, 1500);
}

/** Ask the extension to start its own sign-in. No credentials are sent to it. */
export function connectExtension(): Promise<{ ok: boolean; anvilId?: string; error?: string } | null> {
  return sendToExtension({ type: 'ANVIL_EXTENSION_SIGN_IN' });
}
