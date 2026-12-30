import { describe, expect, it } from 'vitest';
import type { ChordSegment } from '@/core/harmony/chord-track';
import type { Chord } from '@/core/harmony/chords';
import { layoutLens, lensPosition, lensScale } from '@/core/timeline/lens';

const C = (root: number): Chord => ({ root, minor: false });
// Five chords, 4 seconds each.
const segs: ChordSegment[] = [0, 5, 7, 9, 2].map((root, i) => ({
  start: i * 4,
  end: i * 4 + 4,
  chord: C(root),
}));
const measure = (label: string, scale: number) => label.length * 7 * scale;
const nearest = (t: number) =>
  layoutLens(segs, t, measure).reduce((a, b) => (b.scale > a.scale ? b : a));

describe('lensScale', () => {
  it('is biggest at the playhead and shrinks with distance', () => {
    expect(lensScale(0)).toBeCloseTo(2.2);
    expect(lensScale(1)).toBeLessThan(lensScale(0));
    expect(lensScale(2)).toBeLessThan(lensScale(1));
    expect(lensScale(5)).toBeCloseTo(1, 1);
  });
  it('is the same on both sides', () => expect(lensScale(-1.5)).toBe(lensScale(1.5)));
});

describe('lensPosition', () => {
  it('finds the current chord and how far through it we are', () => {
    expect(lensPosition(segs, 6)).toEqual({ current: 1, progress: 0.5 });
    expect(lensPosition(segs, 0)).toEqual({ current: 0, progress: 0 });
  });
  it('stays on the first chord before it starts', () => {
    const late = segs.map((s) => ({ ...s, start: s.start + 10, end: s.end + 10 }));
    expect(lensPosition(late, 2)).toEqual({ current: 0, progress: 0 });
  });
  it('holds at the end of a chord during a gap after it', () => {
    const gappy: ChordSegment[] = [
      { start: 0, end: 4, chord: C(0) },
      { start: 20, end: 24, chord: C(7) },
    ];
    expect(lensPosition(gappy, 10)).toEqual({ current: 0, progress: 1 });
  });
});

describe('layoutLens', () => {
  it('makes the current chord the biggest', () => {
    const pills = layoutLens(segs, 10, measure); // middle of the third chord
    const big = pills.reduce((a, b) => (b.scale > a.scale ? b : a));
    expect(big.index).toBe(2);
    expect(big.nearness).toBeCloseTo(1);
  });

  it('shrinks chords on both sides, more the further they are', () => {
    const pills = layoutLens(segs, 10, measure);
    const scale = (i: number) => pills.find((p) => p.index === i)!.scale;
    expect(scale(2)).toBeGreaterThan(scale(1));
    expect(scale(1)).toBeGreaterThan(scale(0));
    expect(scale(2)).toBeGreaterThan(scale(3));
    expect(scale(3)).toBeGreaterThan(scale(4));
    expect(scale(1)).toBeCloseTo(scale(3)); // symmetric around the middle of chord 2
  });

  it('lists chords left to right in song order', () => {
    const centers = layoutLens(segs, 10, measure).map((p) => p.center);
    expect([...centers].sort((a, b) => a - b)).toEqual(centers);
  });

  it('does not overlap chords', () => {
    const pills = layoutLens(segs, 7, measure);
    for (let i = 1; i < pills.length; i++) {
      const a = pills[i - 1]!;
      const b = pills[i]!;
      expect(b.center - b.width / 2).toBeGreaterThanOrEqual(a.center + a.width / 2);
    }
  });

  it('grows the next chord as it approaches and shrinks the last as it leaves', () => {
    const at = (t: number, index: number) =>
      layoutLens(segs, t, measure).find((p) => p.index === index)!.scale;
    // Chord 1 (4 to 8 s) coming up while playing chord 0.
    expect(at(1, 1)).toBeLessThan(at(2, 1));
    expect(at(2, 1)).toBeLessThan(at(3.9, 1));
    // Chord 0 shrinking as it is left behind.
    expect(at(4.5, 0)).toBeGreaterThan(at(6, 0));
    expect(at(6, 0)).toBeGreaterThan(at(7.9, 0));
  });

  it('hands over smoothly: at the boundary both neighbours are the same size', () => {
    const pills = layoutLens(segs, 4, measure);
    const a = pills.find((p) => p.index === 0)!;
    const b = pills.find((p) => p.index === 1)!;
    expect(a.scale).toBeCloseTo(b.scale, 5);
  });

  it('moves smoothly: no jump in position when the chord changes', () => {
    const centerOf = (t: number) => layoutLens(segs, t, measure).find((p) => p.index === 2)!.center;
    const before = centerOf(7.999);
    const after = centerOf(8.001);
    expect(Math.abs(before - after)).toBeLessThan(0.5);
  });

  it('puts the playhead inside the current chord', () => {
    const pills = layoutLens(segs, 10, measure);
    const cur = pills.find((p) => p.index === 2)!;
    expect(cur.center - cur.width / 2).toBeLessThanOrEqual(0);
    expect(cur.center + cur.width / 2).toBeGreaterThanOrEqual(0);
  });

  it('shows at most `reach` chords on each side', () => {
    const many: ChordSegment[] = Array.from({ length: 30 }, (_, i) => ({
      start: i * 2,
      end: i * 2 + 2,
      chord: C(i % 12),
    }));
    expect(layoutLens(many, 30, measure, { reach: 3 })).toHaveLength(7);
  });

  it('works at the very start and end of the song', () => {
    expect(layoutLens(segs, 0, measure).map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    expect(layoutLens(segs, 19.9, measure).map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    expect(nearest(19.9).index).toBe(4);
  });

  it('is empty with no chords', () => expect(layoutLens([], 5, measure)).toEqual([]));
});
