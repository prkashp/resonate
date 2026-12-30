import { describe, expect, it } from 'vitest';
import {
  CHORD_BUCKET_SECONDS,
  ChordTrack,
  chordModeLabel,
  fewerThreshold,
  isChordMode,
  nextChordMode,
} from '@/core/harmony/chord-track';
import { chordName, type Chord } from '@/core/harmony/chords';
import { decodeChords, encodeChords, sanitizeHarmony } from '@/core/storage/harmony';

const C = (root: number, minor = false): Chord => ({ root, minor });
const names = (t: ChordTrack, min = 0) => t.segments(min).map((s) => chordName(s.chord));

/** Records `chord` from `from` to `to` seconds. */
const play = (t: ChordTrack, chord: Chord | null, from: number, to: number) => {
  for (let s = from; s < to; s += CHORD_BUCKET_SECONDS) t.record(s, chord);
};

describe('ChordTrack', () => {
  it('turns recorded chords into segments in time order', () => {
    const t = new ChordTrack(60);
    play(t, C(0), 0, 4);
    play(t, C(7), 4, 8);
    play(t, C(9, true), 8, 12);
    expect(t.segments()).toEqual([
      { start: 0, end: 4, chord: C(0) },
      { start: 4, end: 8, chord: C(7) },
      { start: 8, end: 12, chord: C(9, true) },
    ]);
  });

  it('leaves out parts not heard yet and parts with no clear chord', () => {
    const t = new ChordTrack(60);
    play(t, C(0), 0, 2);
    play(t, null, 2, 4); // music, but no clear chord
    play(t, C(5), 10, 12); // heard after a skip
    expect(t.segments().map((s) => [s.start, s.end])).toEqual([
      [0, 2],
      [10, 12],
    ]);
  });

  it('keeps the latest reading for a moment heard twice', () => {
    const t = new ChordTrack(10);
    play(t, C(0), 0, 4);
    play(t, C(2), 0, 4);
    expect(names(t)).toEqual(['D']);
  });

  it('reports whether anything changed', () => {
    const t = new ChordTrack(10);
    expect(t.record(1, C(0))).toBe(true);
    expect(t.record(1, C(0))).toBe(false);
    expect(t.record(99, C(0))).toBe(false);
    expect(t.record(-1, C(0))).toBe(false);
  });

  it('simplifies: drops short chords and rejoins the one around them', () => {
    const t = new ChordTrack(60);
    play(t, C(0), 0, 6);
    play(t, C(7), 6, 7); // a one-second blip
    play(t, C(0), 7, 13);
    play(t, C(5), 13, 19);
    expect(names(t)).toEqual(['C', 'G', 'C', 'F']);
    const simple = t.segments(2);
    expect(simple.map((s) => chordName(s.chord))).toEqual(['C', 'F']);
    expect(simple[0]).toMatchObject({ start: 0, end: 13 });
  });

  it('does not join the same chord across a long gap', () => {
    const t = new ChordTrack(60);
    play(t, C(0), 0, 4);
    play(t, C(0), 20, 24);
    expect(t.segments(2)).toHaveLength(2);
  });

  it('grows without losing anything, and never shrinks', () => {
    const t = new ChordTrack(10);
    play(t, C(0), 0, 4);
    const bigger = t.grown(100);
    expect(bigger.data).toHaveLength(200);
    expect(names(bigger)).toEqual(['C']);
    expect(bigger.grown(5)).toBe(bigger);
  });

  it('fills gaps from saved history without overwriting what was just heard', () => {
    const live = new ChordTrack(20);
    play(live, C(0), 0, 4);
    const saved = new ChordTrack(20);
    play(saved, C(7), 0, 8);
    live.mergeFrom(saved);
    expect(live.segments().map((s) => [chordName(s.chord), s.start, s.end])).toEqual([
      ['C', 0, 4],
      ['G', 4, 8],
    ]);
  });

  it('counts how much has been heard', () => {
    const t = new ChordTrack(10);
    expect(t.heardCount()).toBe(0);
    play(t, C(0), 0, 3);
    expect(t.heardCount()).toBe(6);
  });
});

describe('ChordTrack.dominant', () => {
  it('keeps the most common chord in each window', () => {
    const t = new ChordTrack(60);
    // First 8s window: C for 5s then G for 3s, so the window is called C. Next window: F.
    play(t, C(0), 0, 5);
    play(t, C(7), 5, 8);
    play(t, C(5), 8, 16);
    expect(t.dominant(8).map((s) => [chordName(s.chord), s.start, s.end])).toEqual([
      ['C', 0, 8],
      ['F', 8, 16],
    ]);
  });

  it('is calmer than the full view but never empty when chords are short', () => {
    const t = new ChordTrack(60);
    // Chords change every 1.5s, so a "drop short chords" rule would remove them all.
    for (let i = 0; i < 12; i++) play(t, C([0, 5, 7][i % 3] ?? 0), i * 1.5, (i + 1) * 1.5);
    expect(t.segments().length).toBe(12);
    expect(t.segments(6)).toHaveLength(0);
    const calm = t.dominant(6);
    expect(calm.length).toBeGreaterThan(0);
    expect(calm.length).toBeLessThan(12);
  });

  it('joins neighbouring windows with the same chord', () => {
    const t = new ChordTrack(60);
    play(t, C(0), 0, 24);
    expect(t.dominant(6)).toEqual([{ start: 0, end: 24, chord: C(0) }]);
  });

  it('does not claim time that was not heard', () => {
    const t = new ChordTrack(60);
    play(t, C(0), 3, 4);
    expect(t.dominant(10)).toEqual([{ start: 3, end: 4, chord: C(0) }]);
  });

  it('skips windows with no chord at all', () => {
    const t = new ChordTrack(60);
    play(t, null, 0, 10);
    expect(t.dominant(5)).toEqual([]);
  });
});

describe('fewerThreshold', () => {
  it('keeps only long chords on a narrow strip', () => {
    expect(fewerThreshold(2)).toBe(12); // capped
    expect(fewerThreshold(4)).toBeCloseTo(6.5);
  });
  it('keeps more on a wide strip', () => {
    expect(fewerThreshold(9)).toBeCloseTo(26 / 9);
  });
  it('never goes below the minimum', () => {
    expect(fewerThreshold(100)).toBe(2);
  });
  it('is safe for bad input', () => {
    expect(fewerThreshold(0)).toBe(12);
    expect(fewerThreshold(NaN)).toBe(12);
  });
});

describe('chord modes', () => {
  it('cycles all, fewer, off, all', () => {
    expect(nextChordMode('all')).toBe('fewer');
    expect(nextChordMode('fewer')).toBe('off');
    expect(nextChordMode('off')).toBe('all');
  });
  it('has a label for each', () => {
    expect(chordModeLabel('all')).toBe('Chords: all');
    expect(chordModeLabel('fewer')).toBe('Chords: fewer');
    expect(chordModeLabel('off')).toBe('Chords: off');
  });
  it('validates stored values', () => {
    expect(isChordMode('fewer')).toBe(true);
    expect(isChordMode('lots')).toBe(false);
    expect(isChordMode(null)).toBe(false);
  });
});

describe('saving chord history', () => {
  it('round-trips', () => {
    const t = new ChordTrack(120);
    play(t, C(0), 0, 10);
    play(t, C(9, true), 10, 30);
    const back = decodeChords(encodeChords(t));
    expect(back?.duration).toBe(120);
    expect(Array.from(back?.data ?? [])).toEqual(Array.from(t.data));
  });

  it('rejects bad records', () => {
    expect(decodeChords(null)).toBeNull();
    expect(decodeChords({ duration: 10, data: 5 })).toBeNull();
    expect(decodeChords({ duration: 10, data: btoa('short') })).toBeNull();
    expect(decodeChords({ duration: 0, data: '' })).toBeNull();
    expect(decodeChords({ duration: 10, data: '%%%' })).toBeNull();
  });

  it('a bad chord history does not spoil the saved key', () => {
    const good = { v: 1, profile: Array(12).fill(1), seconds: 30 };
    const withBadChords = sanitizeHarmony({ ...good, chords: { duration: 10, data: 'nope' } });
    expect(withBadChords).toEqual(good);
  });

  it('keeps a good chord history', () => {
    const t = new ChordTrack(20);
    play(t, C(0), 0, 4);
    const rec = sanitizeHarmony({
      v: 1,
      profile: Array(12).fill(1),
      seconds: 30,
      chords: encodeChords(t),
    });
    expect(rec?.chords).toEqual(encodeChords(t));
  });

  it('still reads records saved before chord history existed', () => {
    expect(
      sanitizeHarmony({ v: 1, profile: Array(12).fill(1), seconds: 30 })?.chords,
    ).toBeUndefined();
  });
});
