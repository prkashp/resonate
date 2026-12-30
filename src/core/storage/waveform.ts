import { PeakStore } from '../waveform/peaks';
import { base64ToBytes, bytesToBase64 } from './bytes';

const PREFIX = 'wave:';

interface StoredPeaks {
  v: 1;
  duration: number;
  /** Base64 of the peak bytes. */
  data: string;
}

export function encodePeaks(store: PeakStore): StoredPeaks {
  return { v: 1, duration: store.duration, data: bytesToBase64(store.data) };
}

/** Returns null for anything that is not a valid, correctly sized record. */
export function decodePeaks(raw: unknown): PeakStore | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { v, duration, data } = raw as Partial<StoredPeaks>;
  if (v !== 1 || typeof duration !== 'number' || typeof data !== 'string') return null;
  const size = PeakStore.bucketCount(duration);
  if (size === 0) return null;
  const bytes = base64ToBytes(data, size);
  return bytes ? new PeakStore(duration, bytes) : null;
}

export async function loadPeaks(key: string): Promise<PeakStore | null> {
  const stored = await browser.storage.local.get(PREFIX + key);
  return decodePeaks(stored[PREFIX + key]);
}

export async function savePeaks(key: string, store: PeakStore): Promise<void> {
  await browser.storage.local.set({ [PREFIX + key]: encodePeaks(store) });
}
