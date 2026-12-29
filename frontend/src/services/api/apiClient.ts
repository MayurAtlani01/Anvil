import type { ApiRequest, ApiResult, ApiUpload } from '@/background/authSession';
import { API_CONFIG_KEY, EndpointConfig } from '@/config/endpoints';
import { storage } from '../storage/storage';

export async function getAPIConfig(): Promise<EndpointConfig> {
  return await storage.get<EndpointConfig>(API_CONFIG_KEY, {});
}

/**
 * Send an API request through the background service worker, from any extension surface.
 *
 * The worker attaches and refreshes the access token. There is deliberately no direct fetch as a
 * second attempt: from a content script it would carry the page's origin (rejected by CORS), have
 * no credentials, and could repeat a write that already succeeded.
 */
export async function apiRequest(path: string, options: ApiRequest = {}): Promise<ApiResult> {
  try {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) throw new Error('Extension context is unavailable.');
    const response: ApiResult | undefined = await chrome.runtime.sendMessage({
      type: 'FORWARD_API_REQUEST',
      path,
      options: { method: options.method, body: options.body, upload: options.upload },
    });
    if (!response) throw new Error('No response from the background worker.');
    return response;
  } catch (err) {
    return { success: false, reason: 'network', error: err instanceof Error ? err.message : 'Request failed.' };
  }
}

/** Returns null when the request did not succeed; callers then use on-device storage. */
export async function apiFetch<T>(path: string, options: ApiRequest = {}): Promise<T | null> {
  const result = await apiRequest(path, options);
  if (result.success) return result.data as T;
  // Being signed out is a normal state, not a failure worth reporting.
  if (result.reason !== 'signed_out') {
    console.warn(`[Anvil API] ${options.method || 'GET'} ${path.split('?')[0]} failed: ${result.error}`);
  }
  return null;
}

/** Prepare a file for `apiRequest({ upload })`. */
export async function toUpload(file: File, fields?: Record<string, string>): Promise<ApiUpload> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  // In chunks: a whole PDF would exceed the argument limit of String.fromCharCode.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { name: file.name, type: file.type, base64: btoa(binary), fields };
}
