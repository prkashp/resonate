import { PeakStore } from '../waveform/peaks';

const PREFIX = 'wave:';

interface StoredPeaks {
  v: 1;
  duration: number;
  /** Base64 of the peak bytes. */
  data: string;
}

export function encodePeaks(store: PeakStore): StoredPeaks {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < store.data.length; i += chunk) {
    binary += String.fromCharCode(...store.data.subarray(i, i + chunk));
  }
  return { v: 1, duration: store.duration, data: btoa(binary) };
}

/** Returns null for anything that is not a valid, correctly sized record. */
export function decodePeaks(raw: unknown): PeakStore | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { v, duration, data } = raw as Partial<StoredPeaks>;
  if (v !== 1 || typeof duration !== 'number' || typeof data !== 'string') return null;
  const size = PeakStore.bucketCount(duration);
  if (size === 0) return null;
  try {
    const binary = atob(data);
    if (binary.length !== size) return null;
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i++) bytes[i] = binary.charCodeAt(i);
    return new PeakStore(duration, bytes);
  } catch {
    return null;
  }
}

export async function loadPeaks(key: string): Promise<PeakStore | null> {
  const stored = await browser.storage.local.get(PREFIX + key);
  return decodePeaks(stored[PREFIX + key]);
}

export async function savePeaks(key: string, store: PeakStore): Promise<void> {
  await browser.storage.local.set({ [PREFIX + key]: encodePeaks(store) });
}
