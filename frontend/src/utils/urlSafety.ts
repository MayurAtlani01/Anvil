import { pageUrl } from '@/config/pageUrl';

/** Identity of a page for lookups: query, fragment and trailing slash are ignored. */
export function normalizeHttpUrl(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new Error('URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('URL must not be empty.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format.');
  }

  const scheme = parsed.protocol.toLowerCase();
  if (scheme !== 'http:' && scheme !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  if (!parsed.hostname) {
    throw new Error('URL must include a hostname.');
  }

  const host = parsed.hostname.toLowerCase();
  const isDefaultPort =
    (scheme === 'http:' && parsed.port === '80') ||
    (scheme === 'https:' && parsed.port === '443');
  const hostPort = parsed.port && !isDefaultPort ? `${host}:${parsed.port}` : host;

  let path = parsed.pathname || '/';
  if (path.length > 1) {
    path = path.replace(/\/+$/, '') || '/';
  }

  return `${scheme}//${hostPort}${path}`;
}

/** Address stored with user data. Unlike the lookup form it keeps the query, so `watch?v=...` still opens the right page. */
export function savedPageUrl(rawUrl: string): string {
  normalizeHttpUrl(rawUrl);
  return pageUrl(rawUrl.trim());
}

export function tryNormalizeHttpUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  try {
    return normalizeHttpUrl(rawUrl);
  } catch {
    return null;
  }
}

export function urlsMatchExact(a?: string | null, b?: string | null): boolean {
  const normA = tryNormalizeHttpUrl(a);
  const normB = tryNormalizeHttpUrl(b);
  if (!normA || !normB) return false;
  return normA === normB;
}
