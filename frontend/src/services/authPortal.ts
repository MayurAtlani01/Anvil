import { storage } from '@/services/storage/storage';

const DEFAULT_WEBSITE_URL = 'https://anvil-nine-taupe.vercel.app';
const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000';
const EXTENSION_CLIENT_ID = 'anvil-chrome-extension';

export interface AuthPortalResult {
  ok: boolean;
  url: string;
  error?: string;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let str = '';
  for (let i = 0; i < bytes.length; i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateCodeVerifier(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function generateCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function generateState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function getAnvilWebsiteUrl(): Promise<string> {
  try {
    const cfg = await storage.get<{ websiteUrl?: string }>('anvil_api_config', {});
    if (cfg?.websiteUrl && cfg.websiteUrl.trim()) {
      return cfg.websiteUrl.trim().replace(/\/+$/, '');
    }
  } catch {
    // Ignore storage read errors
  }
  const envUrl = import.meta.env.VITE_ANVIL_WEBSITE_URL as string | undefined;
  return envUrl && envUrl.trim() ? envUrl.trim().replace(/\/+$/, '') : DEFAULT_WEBSITE_URL;
}

async function getBackendUrl(): Promise<string> {
  const cfg = await storage.get<{ backendUrl?: string }>('anvil_api_config', {});
  return (cfg?.backendUrl?.trim() || DEFAULT_BACKEND_URL).replace(/\/+$/, '');
}

/**
 * Launches the central ANVIL ID login portal using PKCE S256 + chrome.identity.launchWebAuthFlow
 * when available, falling back to opening /login?source=extension in a browser tab.
 */
export async function openAnvilAuthPortal(
  route: '/login' | '/register' = '/login'
): Promise<AuthPortalResult> {
  const baseUrl = await getAnvilWebsiteUrl();
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  const state = generateState();

  if (typeof chrome !== 'undefined' && chrome.identity?.launchWebAuthFlow && chrome.identity?.getRedirectURL) {
    const redirectUri = chrome.identity.getRedirectURL('anvil-auth');
    const authUrl =
      `${baseUrl}${route}?source=extension` +
      `&client_id=${encodeURIComponent(EXTENSION_CLIENT_ID)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&code_challenge=${encodeURIComponent(codeChallenge)}` +
      `&code_challenge_method=S256` +
      `&state=${encodeURIComponent(state)}`;

    try {
      const callbackUrl = await chrome.identity.launchWebAuthFlow({
        url: authUrl,
        interactive: true,
      });

      if (!callbackUrl) {
        return { ok: false, url: authUrl, error: 'Authentication was cancelled.' };
      }

      const parsed = new URL(callbackUrl);
      const returnedCode = parsed.searchParams.get('code');
      const returnedState = parsed.searchParams.get('state');

      if (!returnedCode || returnedState !== state) {
        return { ok: false, url: authUrl, error: 'Invalid state or missing authorization code.' };
      }

      const backendUrl = await getBackendUrl();
      const tokenRes = await fetch(`${backendUrl}/api/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: returnedCode,
          code_verifier: codeVerifier,
          client_id: EXTENSION_CLIENT_ID,
          redirect_uri: redirectUri,
        }),
      });

      if (!tokenRes.ok) {
        const err = await tokenRes.json().catch(() => ({}));
        return { ok: false, url: authUrl, error: err?.detail || 'Token exchange failed.' };
      }

      const tokenData = await tokenRes.json();
      await Promise.all([
        storage.set('anvil_auth_token', tokenData.access_token),
        storage.set('anvil_refresh_token', tokenData.refresh_token || ''),
        storage.set('anvil_user_profile', tokenData.user),
      ]);

      return { ok: true, url: authUrl };
    } catch (err: any) {
      return { ok: false, url: authUrl, error: err?.message || 'Web auth flow failed.' };
    }
  }

  const fallbackUrl = `${baseUrl}${route}?source=extension`;
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      await chrome.tabs.create({ url: fallbackUrl });
      return { ok: true, url: fallbackUrl };
    }
    if (typeof window !== 'undefined' && window.open) {
      const win = window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      if (win) return { ok: true, url: fallbackUrl };
    }
    return { ok: false, url: fallbackUrl, error: 'Unable to open ANVIL ID login page.' };
  } catch (err: any) {
    return { ok: false, url: fallbackUrl, error: err?.message || 'Failed to open ANVIL ID login page.' };
  }
}
