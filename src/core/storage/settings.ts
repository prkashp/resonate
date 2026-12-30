import { isChordMode, type ChordMode } from '../harmony/chord-track';

const TIMELINE_KEY = 'settings:timeline';

export async function loadTimelineVisible(): Promise<boolean> {
  const stored = await browser.storage.local.get(TIMELINE_KEY);
  return stored[TIMELINE_KEY] === true;
}

export async function saveTimelineVisible(visible: boolean): Promise<void> {
  await browser.storage.local.set({ [TIMELINE_KEY]: visible });
}

const CHORD_MODE_KEY = 'settings:chordMode';

export async function loadChordMode(): Promise<ChordMode> {
  const stored = await browser.storage.local.get(CHORD_MODE_KEY);
  const value = stored[CHORD_MODE_KEY];
  return isChordMode(value) ? value : 'all';
}

export async function saveChordMode(mode: ChordMode): Promise<void> {
  await browser.storage.local.set({ [CHORD_MODE_KEY]: mode });
}
