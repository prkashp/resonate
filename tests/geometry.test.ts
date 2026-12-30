import { describe, expect, it } from 'vitest';
import { hitTest, timeToX, xToTime } from '@/core/timeline/geometry';

describe('timeToX / xToTime', () => {
  it('maps across the width', () => {
    expect(timeToX(50, 100, 400)).toBe(200);
    expect(xToTime(200, 100, 400)).toBe(50);
  });
  it('clamps', () => {
    expect(timeToX(500, 100, 400)).toBe(400);
    expect(xToTime(-30, 100, 400)).toBe(0);
  });
  it('is safe with no duration or width', () => {
    expect(timeToX(5, 0, 400)).toBe(0);
    expect(xToTime(5, 100, 0)).toBe(0);
  });
});

describe('hitTest', () => {
  const loop = { start: 25, end: 75 };
  const markers = [{ id: 'm', time: 50, label: '' }];
  // 100 seconds across 1000px: 10px per second.
  const hit = (x: number, l = loop) => hitTest(x, 1000, 100, l, markers);

  it('finds loop edges', () => {
    expect(hit(252)).toEqual({ kind: 'loop-start' });
    expect(hit(748)).toEqual({ kind: 'loop-end' });
  });
  it('finds markers', () => expect(hit(503)).toEqual({ kind: 'marker', id: 'm' }));
  it('finds nothing in open space', () => expect(hit(100)).toEqual({ kind: 'none' }));
  it('prefers a loop edge over a marker on the same spot', () => {
    expect(hit(500, { start: 50, end: 90 })).toEqual({ kind: 'loop-start' });
  });
  it('works without a loop', () => {
    expect(hitTest(500, 1000, 100, null, markers)).toEqual({ kind: 'marker', id: 'm' });
  });
  it('picks the nearer of two close targets', () => {
    const close = [
      { id: 'a', time: 50, label: '' },
      { id: 'b', time: 50.4, label: '' },
    ];
    expect(hitTest(504, 1000, 100, null, close)).toEqual({ kind: 'marker', id: 'b' });
  });
});
