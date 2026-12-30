import { emptySongData, isEmptySongData, sanitizeSongData, type SongData } from './song-data';

const PREFIX = 'song:';

export async function loadSong(key: string): Promise<SongData> {
  const stored = await browser.storage.local.get(PREFIX + key);
  return sanitizeSongData(stored[PREFIX + key]);
}

export async function saveSong(key: string, data: SongData): Promise<void> {
  // Do not keep an entry for songs the user has not marked up.
  if (isEmptySongData(data)) await browser.storage.local.remove(PREFIX + key);
  else await browser.storage.local.set({ [PREFIX + key]: data });
}

export { emptySongData };
