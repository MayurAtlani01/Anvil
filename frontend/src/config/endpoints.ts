/**
 * Backend and website addresses.
 *
 * Order: Settings panel (`anvil_api_config`) > build-time VITE_* variable > live site (`npm run build`) or
 * local backend (`npm run dev`). The live backend runs on the website's own address.
 */
export interface EndpointConfig {
  backendUrl?: string;
  websiteUrl?: string;
  apiKey?: string;
}

export const API_CONFIG_KEY = 'anvil_api_config';

const LOCAL_BACKEND_URL = 'http://127.0.0.1:8000';
const LOCAL_WEBSITE_URL = 'http://localhost:3000';
const PRODUCTION_WEBSITE_URL = 'https://anvil-nine-taupe.vercel.app';
const DEFAULT_BACKEND_URL = import.meta.env.PROD ? PRODUCTION_WEBSITE_URL : LOCAL_BACKEND_URL;

const clean = (url?: string): string => (url || '').trim().replace(/\/+$/, '');

export function resolveBackendUrl(config: EndpointConfig = {}): string {
  return clean(config.backendUrl) || clean(import.meta.env.VITE_API_BASE_URL) || DEFAULT_BACKEND_URL;
}

/** A local backend is paired with the local website: the hosted site cannot log in to localhost. */
export function resolveWebsiteUrl(config: EndpointConfig = {}): string {
  const configured = clean(config.websiteUrl) || clean(import.meta.env.VITE_ANVIL_WEBSITE_URL);
  if (configured) return configured;
  const host = new URL(resolveBackendUrl(config)).hostname;
  return host === '127.0.0.1' || host === 'localhost' ? LOCAL_WEBSITE_URL : PRODUCTION_WEBSITE_URL;
}
