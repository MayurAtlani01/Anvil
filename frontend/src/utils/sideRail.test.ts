import { beforeEach, describe, expect, it } from 'vitest';
import {
  cleanPosition,
  hideRailEverywhere,
  hideRailOnSite,
  isRailHidden,
  loadVisibility,
  readVisibility,
  showRail,
  siteOf,
} from './sideRail';

describe('side button visibility', () => {
  beforeEach(async () => {
    for (const site of (await loadVisibility()).hiddenSites) await showRail(site);
    await showRail(null);
  });

  it('is visible until the user hides it', async () => {
    expect(isRailHidden(await loadVisibility(), 'example.com')).toBe(false);
  });

  it('hides on one site only', async () => {
    await hideRailOnSite('youtube.com');
    await hideRailOnSite('youtube.com');
    const visibility = await loadVisibility();
    expect(visibility.hiddenSites).toEqual(['youtube.com']);
    expect(isRailHidden(visibility, 'youtube.com')).toBe(true);
    expect(isRailHidden(visibility, 'example.com')).toBe(false);
  });

  it('hides everywhere and comes back without forgetting other sites', async () => {
    await hideRailOnSite('youtube.com');
    await hideRailEverywhere();
    expect(isRailHidden(await loadVisibility(), 'example.com')).toBe(true);
    await showRail('example.com');
    const visibility = await loadVisibility();
    expect(isRailHidden(visibility, 'example.com')).toBe(false);
    expect(isRailHidden(visibility, 'youtube.com')).toBe(true);
    await showRail('youtube.com');
    expect(isRailHidden(await loadVisibility(), 'youtube.com')).toBe(false);
  });

  it('reads site names from web pages only', () => {
    expect(siteOf('https://www.YouTube.com/watch?v=1')).toBe('youtube.com');
    expect(siteOf('chrome://extensions')).toBeNull();
    expect(siteOf(undefined)).toBeNull();
  });

  it('ignores broken stored values', () => {
    expect(readVisibility('yes', 'nope')).toEqual({ hiddenEverywhere: false, hiddenSites: [] });
    expect(cleanPosition('top')).toBe(0.5);
    expect(cleanPosition(7)).toBe(0.95);
  });
});
