import type { Chord } from './chords';

/** Chord history of a song: what chord was heard at each moment. Pure, so it is easy to test. */

export const CHORD_BUCKET_SECONDS = 0.5;
/** Chords shorter than this are left out in "fewer chords" mode, however wide the strip is. */
export const FEWER_MIN_SECONDS = 2;
const FEWER_MAX_SECONDS = 12;
/** Pixels a chord name needs to be readable. */
const LABEL_PIXELS = 26;

/**
 * How long a chord must last to be kept in "fewer chords" mode. Wide strips can keep more;
 * on a narrow strip only long chords are wide enough to carry their name.
 */
export function fewerThreshold(pixelsPerSecond: number): number {
  if (!(pixelsPerSecond > 0)) return FEWER_MAX_SECONDS;
  return Math.min(FEWER_MAX_SECONDS, Math.max(FEWER_MIN_SECONDS, LABEL_PIXELS / pixelsPerSecond));
}

const UNKNOWN = 0;
const NO_CHORD = 1;
const FIRST_CHORD = 2;

export interface ChordSegment {
  start: number;
  end: number;
  chord: Chord;
}

const codeOf = (c: Chord | null): number =>
  c ? FIRST_CHORD + c.root + (c.minor ? 12 : 0) : NO_CHORD;
const chordOf = (code: number): Chord => ({
  root: (code - FIRST_CHORD) % 12,
  minor: code - FIRST_CHORD >= 12,
});

export class ChordTrack {
  readonly data: Uint8Array;

  constructor(
    readonly duration: number,
    data?: Uint8Array,
  ) {
    const size = ChordTrack.bucketCount(duration);
    this.data = data && data.length === size ? data : new Uint8Array(size);
  }

  static bucketCount(duration: number): number {
    return Number.isFinite(duration) && duration > 0
      ? Math.ceil(duration / CHORD_BUCKET_SECONDS)
      : 0;
  }

  /** Same history, long enough for `duration`. Browsers can report a short length while loading. */
  grown(duration: number): ChordTrack {
    const size = ChordTrack.bucketCount(duration);
    if (size <= this.data.length) return this;
    const data = new Uint8Array(size);
    data.set(this.data);
    return new ChordTrack(Math.max(duration, this.duration), data);
  }

  /** Notes what was heard at `time` (null means music with no clear chord). True if it changed. */
  record(time: number, chord: Chord | null): boolean {
    const i = Math.floor(time / CHORD_BUCKET_SECONDS);
    if (!(i >= 0 && i < this.data.length)) return false;
    const code = codeOf(chord);
    if (this.data[i] === code) return false;
    this.data[i] = code;
    return true;
  }

  /** Fills in gaps from another history, without overwriting anything already heard. */
  mergeFrom(other: ChordTrack): void {
    const n = Math.min(this.data.length, other.data.length);
    for (let i = 0; i < n; i++) {
      if (this.data[i] === UNKNOWN) this.data[i] = other.data[i] ?? UNKNOWN;
    }
  }

  /** Number of half-seconds heard so far. */
  heardCount(): number {
    let n = 0;
    for (const v of this.data) if (v !== UNKNOWN) n++;
    return n;
  }

  /**
   * Runs of the same chord. With `minSeconds`, drops shorter runs and joins the same chord
   * back together when only a short run (or gap) separated it.
   */
  segments(minSeconds = 0): ChordSegment[] {
    const runs: ChordSegment[] = [];
    let current: { code: number; from: number } | null = null;
    const close = (to: number): void => {
      if (current && current.code >= FIRST_CHORD) {
        runs.push({
          start: current.from * CHORD_BUCKET_SECONDS,
          end: to * CHORD_BUCKET_SECONDS,
          chord: chordOf(current.code),
        });
      }
      current = null;
    };
    for (let i = 0; i < this.data.length; i++) {
      const code = this.data[i] ?? UNKNOWN;
      if (current && current.code !== code) close(i);
      current ??= { code, from: i };
    }
    close(this.data.length);

    if (minSeconds <= 0) return runs;
    const kept = runs.filter((r) => r.end - r.start >= minSeconds);
    const joined: ChordSegment[] = [];
    for (const seg of kept) {
      const prev = joined[joined.length - 1];
      if (
        prev &&
        prev.chord.root === seg.chord.root &&
        prev.chord.minor === seg.chord.minor &&
        seg.start - prev.end < minSeconds
      ) {
        prev.end = seg.end;
      } else {
        joined.push({ ...seg });
      }
    }
    return joined;
  }

  /**
   * A calmer view: splits the song into windows of `windowSeconds` and keeps the most common
   * chord in each, so brief passing chords disappear but the progression stays. Neighbouring
   * windows with the same chord join up. A block never claims time that was not heard.
   */
  dominant(windowSeconds: number): ChordSegment[] {
    const per = Math.max(1, Math.round(windowSeconds / CHORD_BUCKET_SECONDS));
    const out: ChordSegment[] = [];
    for (let from = 0; from < this.data.length; from += per) {
      const to = Math.min(this.data.length, from + per);
      const counts = new Map<number, number>();
      let first = -1;
      let last = -1;
      for (let i = from; i < to; i++) {
        const code = this.data[i] ?? UNKNOWN;
        if (code < FIRST_CHORD) continue;
        counts.set(code, (counts.get(code) ?? 0) + 1);
        if (first < 0) first = i;
        last = i;
      }
      let best = -1;
      let bestCount = 0;
      for (const [code, n] of counts) {
        if (n > bestCount) {
          best = code;
          bestCount = n;
        }
      }
      if (best < 0) continue;
      const seg: ChordSegment = {
        start: first * CHORD_BUCKET_SECONDS,
        end: (last + 1) * CHORD_BUCKET_SECONDS,
        chord: chordOf(best),
      };
      const prev = out[out.length - 1];
      if (
        prev &&
        prev.chord.root === seg.chord.root &&
        prev.chord.minor === seg.chord.minor &&
        seg.start - prev.end <= 1
      ) {
        prev.end = seg.end;
      } else {
        out.push(seg);
      }
    }
    return out;
  }
}

/** Which chords the strip shows. */
export type ChordMode = 'all' | 'fewer' | 'off';

export const nextChordMode = (mode: ChordMode): ChordMode =>
  mode === 'all' ? 'fewer' : mode === 'fewer' ? 'off' : 'all';

export const chordModeLabel = (mode: ChordMode): string =>
  mode === 'all' ? 'Chords: all' : mode === 'fewer' ? 'Chords: fewer' : 'Chords: off';

export const isChordMode = (v: unknown): v is ChordMode =>
  v === 'all' || v === 'fewer' || v === 'off';
