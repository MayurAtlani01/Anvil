import { storage } from '@/services/storage/storage';

const DEFAULT_WEBSITE_URL = 'https://anvil-nine-taupe.vercel.app';

export interface AuthPortalResult {
  ok: boolean;
  url: string;
  error?: string;
}

/**
 * Resolves the configurable ANVIL website base URL.
 * Priority: chrome.storage.local override -> VITE_ANVIL_WEBSITE_URL -> default.
 */
export async function getAnvilWebsiteUrl(): Promise<string> {
  try {
    const cfg = await storage.get<{ websiteUrl?: string }>('anvil_api_config', {});
    if (cfg?.websiteUrl && cfg.websiteUrl.trim()) {
      return cfg.websiteUrl.trim().replace(/\/+$/, '');
    }
  } catch {
    // Ignore storage read errors and fall back to env/default
  }

  const envUrl = import.meta.env.VITE_ANVIL_WEBSITE_URL as string | undefined;
  if (envUrl && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }

  return DEFAULT_WEBSITE_URL;
}

/**
 * Opens the central ANVIL ID login portal in a browser tab.
 * Future PKCE / Chrome Identity handoff will attach to this flow.
 */
export async function openAnvilAuthPortal(
  route: '/login' | '/register' = '/login'
): Promise<AuthPortalResult> {
  const baseUrl = await getAnvilWebsiteUrl();
  const targetUrl = `${baseUrl}${route}?source=extension`;

  try {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      await chrome.tabs.create({ url: targetUrl });
      return { ok: true, url: targetUrl };
    }

    if (typeof window !== 'undefined' && window.open) {
      const win = window.open(targetUrl, '_blank', 'noopener,noreferrer');
      if (win) {
        return { ok: true, url: targetUrl };
      }
    }

    return {
      ok: false,
      url: targetUrl,
      error: 'Unable to open browser tab for ANVIL ID login.',
    };
  } catch (err: any) {
    return {
      ok: false,
      url: targetUrl,
      error: err?.message || 'Failed to open ANVIL ID login page.',
    };
  }
}
