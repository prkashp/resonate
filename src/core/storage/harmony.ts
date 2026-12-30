import { ChordTrack } from '../harmony/chord-track';
import { base64ToBytes, bytesToBase64 } from './bytes';

const PREFIX = 'harm:';

/** What we remember about a song's notes, so its key and chords are known on the next visit. */
export interface StoredHarmony {
  v: 1;
  profile: number[];
  seconds: number;
  /** Chord history, if any has been recorded. */
  chords?: { duration: number; data: string };
}

export const encodeChords = (track: ChordTrack): NonNullable<StoredHarmony['chords']> => ({
  duration: track.duration,
  data: bytesToBase64(track.data),
});

/** Returns null for anything that is not a valid, correctly sized record. */
export function decodeChords(raw: unknown): ChordTrack | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { duration, data } = raw as { duration?: unknown; data?: unknown };
  if (typeof duration !== 'number' || typeof data !== 'string') return null;
  const size = ChordTrack.bucketCount(duration);
  if (size === 0) return null;
  const bytes = base64ToBytes(data, size);
  return bytes ? new ChordTrack(duration, bytes) : null;
}

/** Returns null for anything that is not a valid record. A bad chord history is dropped, not fatal. */
export function sanitizeHarmony(raw: unknown): StoredHarmony | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { v, profile, seconds, chords } = raw as Partial<StoredHarmony>;
  if (v !== 1 || !Array.isArray(profile) || profile.length !== 12) return null;
  if (!profile.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return null;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const clean: StoredHarmony = { v: 1, profile: [...profile], seconds };
  const track = decodeChords(chords);
  if (track) clean.chords = encodeChords(track);
  return clean;
}

export async function loadHarmony(key: string): Promise<StoredHarmony | null> {
  const stored = await browser.storage.local.get(PREFIX + key);
  return sanitizeHarmony(stored[PREFIX + key]);
}

export async function saveHarmony(key: string, data: StoredHarmony): Promise<void> {
  await browser.storage.local.set({ [PREFIX + key]: data });
}
