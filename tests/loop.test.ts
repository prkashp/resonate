import { describe, expect, it } from 'vitest';
import {
  addMarker,
  formatTime,
  loopWrapTarget,
  makeLoop,
  nextMarker,
  previousBoundary,
  sectionLoop,
  type Marker,
} from '@/core/loop/loop';

const m = (id: string, time: number): Marker => ({ id, time, label: '' });

describe('makeLoop', () => {
  it('orders the points', () => expect(makeLoop(10, 4)).toEqual({ start: 4, end: 10 }));
  it('rejects loops that are too short', () => expect(makeLoop(5, 5.1)).toBeNull());
  it('rejects non-finite input', () => expect(makeLoop(0, Infinity)).toBeNull());
});

describe('addMarker', () => {
  it('keeps markers sorted', () => {
    const list = addMarker(addMarker([], 20, 'b'), 5, 'a');
    expect(list.map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('ignores a marker right next to an existing one', () => {
    expect(addMarker([m('a', 10)], 10.1, 'b')).toHaveLength(1);
  });
  it('ignores invalid times', () => {
    expect(addMarker([], -1, 'a')).toHaveLength(0);
    expect(addMarker([], NaN, 'a')).toHaveLength(0);
  });
  it('does not mutate its input', () => {
    const input = [m('a', 1)];
    addMarker(input, 9, 'b');
    expect(input).toHaveLength(1);
  });
});

describe('previousBoundary', () => {
  const markers = [m('a', 10), m('b', 20)];
  it('goes to the start of the current section', () => {
    expect(previousBoundary(markers, 25)).toBe(20);
  });
  it('goes one section back when just after a marker', () => {
    expect(previousBoundary(markers, 20.5)).toBe(10);
  });
  it('goes to the start of the song before the first marker', () => {
    expect(previousBoundary(markers, 3)).toBe(0);
  });
  it('is 0 with no markers', () => expect(previousBoundary([], 50)).toBe(0));
});

describe('nextMarker', () => {
  const markers = [m('a', 10), m('b', 20)];
  it('finds the next marker', () => expect(nextMarker(markers, 12)?.id).toBe('b'));
  it('skips a marker we are standing on', () => expect(nextMarker(markers, 10)?.id).toBe('b'));
  it('returns null after the last', () => expect(nextMarker(markers, 21)).toBeNull());
});

describe('sectionLoop', () => {
  const markers = [m('a', 10), m('b', 20)];
  it('runs to the next marker', () => {
    expect(sectionLoop(markers, 'a', 100)).toEqual({ start: 10, end: 20 });
  });
  it('runs to the end for the last marker', () => {
    expect(sectionLoop(markers, 'b', 100)).toEqual({ start: 20, end: 100 });
  });
  it('is null for an unknown id', () => expect(sectionLoop(markers, 'x', 100)).toBeNull());
  it('is null when the duration is unknown', () => {
    expect(sectionLoop(markers, 'b', NaN)).toBeNull();
  });
});

describe('loopWrapTarget', () => {
  const loop = { start: 5, end: 10 };
  it('jumps back once past the end', () => expect(loopWrapTarget(10, loop, true)).toBe(5));
  it('does nothing inside the loop', () => expect(loopWrapTarget(7, loop, true)).toBeNull());
  it('does nothing when disabled', () => expect(loopWrapTarget(12, loop, false)).toBeNull());
  it('does nothing without a loop', () => expect(loopWrapTarget(12, null, true)).toBeNull());
});

describe('formatTime', () => {
  it('formats minutes, seconds and tenths', () => expect(formatTime(75.34)).toBe('1:15.3'));
  it('handles bad input', () => expect(formatTime(NaN)).toBe('0:00.0'));
});
