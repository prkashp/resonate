import type { Loop, Marker } from '../loop/loop';

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export function timeToX(time: number, duration: number, width: number): number {
  return duration > 0 ? clamp01(time / duration) * width : 0;
}

export function xToTime(x: number, duration: number, width: number): number {
  return width > 0 ? clamp01(x / width) * duration : 0;
}

export type Hit =
  { kind: 'loop-start' } | { kind: 'loop-end' } | { kind: 'marker'; id: string } | { kind: 'none' };

/** What is under the pointer: the closest loop edge or marker within `tolerance` pixels. */
export function hitTest(
  x: number,
  width: number,
  duration: number,
  loop: Loop | null,
  markers: readonly Marker[],
  tolerance = 6,
): Hit {
  let best: { hit: Hit; distance: number } | null = null;
  const consider = (hit: Hit, at: number, bias = 0): void => {
    const distance = Math.abs(x - timeToX(at, duration, width)) + bias;
    if (distance <= tolerance && (!best || distance < best.distance)) best = { hit, distance };
  };
  // A tiny bias makes loop edges win over a marker sitting on the same spot.
  if (loop) {
    consider({ kind: 'loop-start' }, loop.start);
    consider({ kind: 'loop-end' }, loop.end);
  }
  for (const m of markers) consider({ kind: 'marker', id: m.id }, m.time, 0.01);
  return best ? (best as { hit: Hit }).hit : { kind: 'none' };
}
