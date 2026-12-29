import { storage } from '@/services/storage/storage';

export const RAIL_HIDDEN_KEY = 'anvil_rail_hidden';
export const RAIL_HIDDEN_SITES_KEY = 'anvil_rail_hidden_sites';
export const RAIL_POSITION_KEY = 'anvil_rail_position';

/** Where the side button sits by default, as a share of the window height. */
export const DEFAULT_RAIL_POSITION = 0.5;

export interface RailVisibility {
  hiddenEverywhere: boolean;
  hiddenSites: string[];
}

/** The site name of a normal web page, without "www."; null for browser pages. */
export function siteOf(url: string | undefined | null): string | null {
  try {
    const parsed = new URL(url || '');
    if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname) return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function readVisibility(hidden: unknown, sites: unknown): RailVisibility {
  return {
    hiddenEverywhere: hidden === true,
    hiddenSites: Array.isArray(sites) ? sites.filter((s): s is string => typeof s === 'string') : [],
  };
}

export function isRailHidden(visibility: RailVisibility, site: string | null): boolean {
  return visibility.hiddenEverywhere || (site !== null && visibility.hiddenSites.includes(site));
}

/** Keeps the saved position usable even if the stored value is missing or broken. */
export function cleanPosition(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_RAIL_POSITION;
  return Math.min(0.95, Math.max(0.05, value));
}

export async function loadVisibility(): Promise<RailVisibility> {
  const [hidden, sites] = await Promise.all([
    storage.get<unknown>(RAIL_HIDDEN_KEY, false),
    storage.get<unknown>(RAIL_HIDDEN_SITES_KEY, []),
  ]);
  return readVisibility(hidden, sites);
}

export async function hideRailOnSite(site: string): Promise<void> {
  const { hiddenSites } = await loadVisibility();
  if (!hiddenSites.includes(site)) await storage.set(RAIL_HIDDEN_SITES_KEY, [...hiddenSites, site]);
}

export async function hideRailEverywhere(): Promise<void> {
  await storage.set(RAIL_HIDDEN_KEY, true);
}

/** Brings the side button back, also on this site if it was hidden here. */
export async function showRail(site: string | null): Promise<void> {
  const { hiddenSites } = await loadVisibility();
  await storage.set(RAIL_HIDDEN_KEY, false);
  if (site !== null && hiddenSites.includes(site)) {
    await storage.set(RAIL_HIDDEN_SITES_KEY, hiddenSites.filter((s) => s !== site));
  }
}
