import { MAX_MARKERS, makeLoop, sortMarkers, type Loop, type Marker } from '../loop/loop';

/** Everything we remember about one song. */
export interface SongData {
  markers: Marker[];
  loop: Loop | null;
  loopEnabled: boolean;
}

export const emptySongData = (): SongData => ({ markers: [], loop: null, loopEnabled: false });

export const isEmptySongData = (d: SongData): boolean => d.markers.length === 0 && d.loop === null;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Storage can hold anything (old versions, hand edits), so validate before trusting it. */
export function sanitizeSongData(raw: unknown): SongData {
  if (!isRecord(raw)) return emptySongData();

  const seen = new Set<string>();
  const markers: Marker[] = [];
  if (Array.isArray(raw.markers)) {
    for (const item of raw.markers.slice(0, MAX_MARKERS)) {
      if (!isRecord(item)) continue;
      const { id, time, label } = item;
      if (typeof id !== 'string' || seen.has(id)) continue;
      if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) continue;
      seen.add(id);
      markers.push({ id, time, label: typeof label === 'string' ? label.slice(0, 80) : '' });
    }
  }

  let loop: Loop | null = null;
  if (
    isRecord(raw.loop) &&
    typeof raw.loop.start === 'number' &&
    typeof raw.loop.end === 'number'
  ) {
    loop = makeLoop(raw.loop.start, raw.loop.end);
  }

  return {
    markers: sortMarkers(markers),
    loop,
    loopEnabled: loop !== null && raw.loopEnabled === true,
  };
}

/** A stable per-song key, or null on pages we do not support. */
export function songKeyFromUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.hostname !== 'youtube.com' && !url.hostname.endsWith('.youtube.com')) return null;
  if (url.pathname === '/watch') {
    const v = url.searchParams.get('v');
    return v ? `yt:${v}` : null;
  }
  const shorts = /^\/shorts\/([\w-]+)/.exec(url.pathname);
  return shorts ? `yt:${shorts[1]}` : null;
}
