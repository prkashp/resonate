/** Pure loop and marker logic. No browser APIs, so it is easy to test. */

export const MIN_LOOP_SECONDS = 0.2;
export const MARKER_MERGE_SECONDS = 0.25;
/** Pressing "previous" more than this far into a section restarts it instead of going back one. */
export const RESTART_THRESHOLD_SECONDS = 1;
export const MAX_MARKERS = 200;

export interface Loop {
  start: number;
  end: number;
}

export interface Marker {
  id: string;
  time: number;
  /** User-given name. Empty means "show the default name for its position". */
  label: string;
}

/** Builds a loop from two points in either order, or null if too short to be useful. */
export function makeLoop(a: number, b: number): Loop | null {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  return end - start >= MIN_LOOP_SECONDS ? { start, end } : null;
}

export function sortMarkers(markers: readonly Marker[]): Marker[] {
  return [...markers].sort((x, y) => x.time - y.time);
}

/** Adds a marker, ignoring invalid times and duplicates within a quarter second. */
export function addMarker(markers: readonly Marker[], time: number, id: string): Marker[] {
  if (!Number.isFinite(time) || time < 0) return [...markers];
  if (markers.length >= MAX_MARKERS) return [...markers];
  if (markers.some((m) => Math.abs(m.time - time) < MARKER_MERGE_SECONDS)) return [...markers];
  return sortMarkers([...markers, { id, time, label: '' }]);
}

/** Where "previous" should go: the start of the current section, or the one before it. */
export function previousBoundary(markers: readonly Marker[], time: number): number {
  const boundaries = [0, ...sortMarkers(markers).map((m) => m.time)];
  let target = 0;
  for (const b of boundaries) {
    if (b < time - RESTART_THRESHOLD_SECONDS) target = b;
  }
  return target;
}

export function nextMarker(markers: readonly Marker[], time: number): Marker | null {
  return sortMarkers(markers).find((m) => m.time > time + 0.05) ?? null;
}

/** The loop from a marker to the next marker, or to the end of the media for the last one. */
export function sectionLoop(markers: readonly Marker[], id: string, duration: number): Loop | null {
  const sorted = sortMarkers(markers);
  const index = sorted.findIndex((m) => m.id === id);
  const marker = sorted[index];
  if (!marker) return null;
  return makeLoop(marker.time, sorted[index + 1]?.time ?? duration);
}

/** If playback has passed the end of an enabled loop, returns the time to jump back to. */
export function loopWrapTarget(time: number, loop: Loop | null, enabled: boolean): number | null {
  if (!enabled || !loop) return null;
  return time >= loop.end ? loop.start : null;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0';
  const whole = Math.floor(seconds);
  const tenths = Math.floor((seconds - whole) * 10);
  const m = Math.floor(whole / 60);
  const s = String(whole % 60).padStart(2, '0');
  return `${m}:${s}.${tenths}`;
}
