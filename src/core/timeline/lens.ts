import { chordName, type Chord } from '../harmony/chords';
import type { ChordSegment } from '../harmony/chord-track';

/**
 * The "Dock" effect for chords: the chord playing now is drawn biggest, and the ones just
 * before and after it shrink away on either side. Sizes slide smoothly as the song moves, so
 * a chord grows as it approaches the playhead and shrinks again as it leaves.
 *
 * This only works out sizes and positions; drawing is done elsewhere.
 */

export interface LensOptions {
  /** Size of the nearest chord compared with a far one. */
  maxScale?: number;
  /** How quickly the size falls off, measured in chords. */
  sigma?: number;
  /** How many chords to show on each side. */
  reach?: number;
  /** Space between chords, in pixels. */
  gap?: number;
}

export interface LensPill {
  /** Position in the segment list. */
  index: number;
  chord: Chord;
  /** 1 for a far chord up to `maxScale` for the nearest. */
  scale: number;
  /** 0 for far, 1 for the nearest. */
  nearness: number;
  width: number;
  /** Centre of the pill, in pixels from the playhead (negative is to the left). */
  center: number;
}

const DEFAULTS = { maxScale: 2.2, sigma: 1.4, reach: 4, gap: 5 };

/** Size for a chord that is `distance` chords away from the playhead. */
export function lensScale(
  distance: number,
  maxScale = DEFAULTS.maxScale,
  sigma = DEFAULTS.sigma,
): number {
  return 1 + (maxScale - 1) * Math.exp(-((distance / sigma) ** 2));
}

/** Where the playhead is within the list: the chord's position plus how far through it we are. */
export function lensPosition(
  segments: readonly ChordSegment[],
  time: number,
): { current: number; progress: number } {
  let current = 0;
  for (let i = 0; i < segments.length; i++) {
    if (time >= (segments[i]?.start ?? Infinity)) current = i;
    else break;
  }
  const seg = segments[current];
  if (!seg || time <= seg.start) return { current, progress: 0 };
  const length = seg.end - seg.start;
  return { current, progress: length > 0 ? Math.min(1, (time - seg.start) / length) : 1 };
}

/**
 * Sizes and positions for the chords around `time`. `measure` returns the width in pixels of
 * a chord name drawn at a given scale.
 */
export function layoutLens(
  segments: readonly ChordSegment[],
  time: number,
  measure: (label: string, scale: number) => number,
  options: LensOptions = {},
): LensPill[] {
  const { maxScale, sigma, reach, gap } = { ...DEFAULTS, ...options };
  if (segments.length === 0) return [];

  const { current, progress } = lensPosition(segments, time);
  const position = current + progress;
  const lo = Math.max(0, current - reach);
  const hi = Math.min(segments.length - 1, current + reach);

  const pills: LensPill[] = [];
  let left = 0;
  let playheadAt = 0;
  for (let i = lo; i <= hi; i++) {
    const seg = segments[i];
    if (!seg) continue;
    // Distance from the middle of this chord to the playhead, in chords.
    const scale = lensScale(Math.abs(i + 0.5 - position), maxScale, sigma);
    const width = measure(chordName(seg.chord), scale) + 12 * scale;
    // Cross the gap too, so the row glides at the handover instead of jumping by one gap.
    if (i === current) playheadAt = left + progress * (width + gap);
    pills.push({
      index: i,
      chord: seg.chord,
      scale,
      nearness: (scale - 1) / (maxScale - 1),
      width,
      center: left + width / 2,
    });
    left += width + gap;
  }
  // Slide the whole row so the playhead sits at 0.
  return pills.map((p) => ({ ...p, center: p.center - playheadAt }));
}
