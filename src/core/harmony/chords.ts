import { pitchClassName } from './notes';

export interface Chord {
  /** Pitch class of the root, 0 is C. */
  root: number;
  minor: boolean;
}

export const chordName = (c: Chord): string => pitchClassName(c.root) + (c.minor ? 'm' : '');

/** Below this similarity there is no clear chord (flat noise scores about 0.5). */
export const MIN_CHORD_SCORE = 0.6;

const MAJOR = [0, 4, 7];
const MINOR = [0, 3, 7];

const TEMPLATES = Array.from({ length: 24 }, (_, i) => {
  const chord: Chord = { root: i % 12, minor: i >= 12 };
  const t = new Float32Array(12);
  for (const offset of chord.minor ? MINOR : MAJOR) t[(chord.root + offset) % 12] = 1;
  return { chord, t, norm: Math.sqrt(3) };
});

/** The major or minor triad that best fits these 12 note strengths, with a 0 to 1 score. */
export function matchChord(chroma: ArrayLike<number>): { chord: Chord; score: number } | null {
  let magnitude = 0;
  for (let i = 0; i < 12; i++) magnitude += (chroma[i] ?? 0) ** 2;
  if (magnitude <= 0) return null;
  magnitude = Math.sqrt(magnitude);

  let best: { chord: Chord; score: number } | null = null;
  for (const { chord, t, norm } of TEMPLATES) {
    let dot = 0;
    for (let i = 0; i < 12; i++) dot += (chroma[i] ?? 0) * (t[i] ?? 0);
    const score = dot / (magnitude * norm);
    if (!best || score > best.score) best = { chord, score };
  }
  return best;
}

const sameChord = (a: Chord | null, b: Chord | null): boolean =>
  a === b || (!!a && !!b && a.root === b.root && a.minor === b.minor);

/**
 * Turns a noisy stream of readings into a steady "current chord": averages recent frames
 * and only switches once a new chord has won several frames in a row.
 */
export class ChordTracker {
  current: Chord | null = null;

  private smooth = new Float32Array(12);
  private candidate: Chord | null = null;
  private streak = 0;
  private unclear = 0;
  private silent = 0;

  constructor(
    private readonly alpha = 0.5,
    private readonly confirmFrames = 3,
  ) {}

  /** Feed one frame; pass null for silence. Returns the current chord. */
  push(chroma: ArrayLike<number> | null): Chord | null {
    let sum = 0;
    if (chroma) for (let i = 0; i < 12; i++) sum += chroma[i] ?? 0;

    if (!chroma || sum <= 0) {
      if (++this.silent >= 3) this.reset();
      return this.current;
    }
    this.silent = 0;
    for (let i = 0; i < 12; i++) {
      this.smooth[i] =
        this.alpha * ((chroma[i] ?? 0) / sum) + (1 - this.alpha) * (this.smooth[i] ?? 0);
    }

    const match = matchChord(this.smooth);
    if (!match || match.score < MIN_CHORD_SCORE) {
      if (++this.unclear >= 5) this.current = null;
      return this.current;
    }
    this.unclear = 0;

    if (sameChord(match.chord, this.current)) {
      this.candidate = null;
      this.streak = 0;
    } else {
      this.streak = sameChord(match.chord, this.candidate) ? this.streak + 1 : 1;
      this.candidate = match.chord;
      if (this.streak >= (this.current ? this.confirmFrames : 2)) {
        this.current = this.candidate;
        this.candidate = null;
        this.streak = 0;
      }
    }
    return this.current;
  }

  reset(): void {
    this.smooth.fill(0);
    this.current = null;
    this.candidate = null;
    this.streak = 0;
    this.unclear = 0;
    this.silent = 0;
  }
}
