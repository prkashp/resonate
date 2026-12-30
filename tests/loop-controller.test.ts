import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoopController, type LoopMedia } from '@/core/loop/loop-controller';

class FakeMedia extends EventTarget {
  currentTime = 0;
  duration = 100;
  paused = false;
  play = vi.fn(() => Promise.resolve());
}

let media: FakeMedia;
let changes: number;
let ids: number;
let ctl: LoopController;
let active: boolean;

beforeEach(() => {
  media = new FakeMedia();
  changes = 0;
  ids = 0;
  active = true;
  ctl = new LoopController(
    media as unknown as LoopMedia,
    () => changes++,
    () => `id${++ids}`,
    () => active,
  );
});

describe('A-B cycle', () => {
  it('sets A, then B, then clears', () => {
    media.currentTime = 10;
    ctl.cycleAB();
    expect(ctl.pendingStart).toBe(10);
    expect(ctl.data.loop).toBeNull();

    media.currentTime = 20;
    ctl.cycleAB();
    expect(ctl.data.loop).toEqual({ start: 10, end: 20 });
    expect(ctl.data.loopEnabled).toBe(true);
    expect(ctl.pendingStart).toBeNull();

    ctl.cycleAB();
    expect(ctl.data.loop).toBeNull();
    expect(ctl.data.loopEnabled).toBe(false);
    expect(changes).toBe(3);
  });

  it('accepts B before A', () => {
    media.currentTime = 30;
    ctl.cycleAB();
    media.currentTime = 12;
    ctl.cycleAB();
    expect(ctl.data.loop).toEqual({ start: 12, end: 30 });
  });

  it('drops a loop that is too short', () => {
    media.currentTime = 10;
    ctl.cycleAB();
    ctl.cycleAB();
    expect(ctl.data.loop).toBeNull();
    expect(ctl.pendingStart).toBeNull();
  });
});

describe('looping', () => {
  beforeEach(() => {
    media.currentTime = 10;
    ctl.cycleAB();
    media.currentTime = 20;
    ctl.cycleAB();
  });

  it('jumps back to the start once past the end', () => {
    media.currentTime = 20.01;
    ctl.check();
    expect(media.currentTime).toBe(10);
  });

  it('leaves playback alone inside the loop', () => {
    media.currentTime = 15;
    ctl.check();
    expect(media.currentTime).toBe(15);
  });

  it('stops looping when paused off', () => {
    ctl.toggleEnabled();
    media.currentTime = 25;
    ctl.check();
    expect(media.currentTime).toBe(25);
  });

  it('moves to the loop start when resumed from outside it', () => {
    ctl.toggleEnabled();
    media.currentTime = 50;
    ctl.toggleEnabled();
    expect(media.currentTime).toBe(10);
  });

  it('restarts the loop when the media ends', () => {
    ctl.attach();
    media.dispatchEvent(new Event('ended'));
    expect(media.currentTime).toBe(10);
    expect(media.play).toHaveBeenCalled();
    ctl.detach();
  });
});

describe('setLoop', () => {
  it('sets and enables a loop from two times', () => {
    ctl.setLoop(40, 12);
    expect(ctl.data.loop).toEqual({ start: 12, end: 40 });
    expect(ctl.data.loopEnabled).toBe(true);
  });
  it('ignores a loop that is too short', () => {
    ctl.setLoop(5, 5.05);
    expect(ctl.data.loop).toBeNull();
    expect(changes).toBe(0);
  });
});

describe('markers', () => {
  it('adds, renames, jumps to and removes', () => {
    media.currentTime = 30;
    ctl.addMarkerHere();
    expect(ctl.data.markers).toEqual([{ id: 'id1', time: 30, label: '' }]);

    ctl.renameMarker('id1', '  Chorus  ');
    expect(ctl.data.markers[0]?.label).toBe('Chorus');

    media.currentTime = 0;
    ctl.goToMarker('id1');
    expect(media.currentTime).toBe(30);

    ctl.removeMarker('id1');
    expect(ctl.data.markers).toHaveLength(0);
  });

  it('loops from a marker to the next', () => {
    media.currentTime = 10;
    ctl.addMarkerHere();
    media.currentTime = 40;
    ctl.addMarkerHere();
    ctl.loopSection('id1');
    expect(ctl.data.loop).toEqual({ start: 10, end: 40 });
    expect(ctl.data.loopEnabled).toBe(true);
    expect(media.currentTime).toBe(10);
  });

  it('steps between markers', () => {
    for (const t of [10, 40]) {
      media.currentTime = t;
      ctl.addMarkerHere();
    }
    media.currentTime = 0;
    ctl.next();
    expect(media.currentTime).toBe(10);
    ctl.next();
    expect(media.currentTime).toBe(40);
    ctl.previous();
    expect(media.currentTime).toBe(10);
  });

  it('does not seek past the end of the media', () => {
    ctl.seek(500);
    expect(media.currentTime).toBe(100);
  });
});

describe('load', () => {
  it('replaces state and clears a pending A', () => {
    media.currentTime = 5;
    ctl.cycleAB();
    ctl.load({ markers: [], loop: { start: 1, end: 2 }, loopEnabled: false });
    expect(ctl.pendingStart).toBeNull();
    expect(ctl.data.loop).toEqual({ start: 1, end: 2 });
  });
});

describe('while something else is playing (ads)', () => {
  it('does not wrap playback', () => {
    ctl.load({ markers: [], loop: { start: 10, end: 20 }, loopEnabled: true });
    active = false;
    media.currentTime = 25;
    ctl.check();
    expect(media.currentTime).toBe(25);
    active = true;
    ctl.check();
    expect(media.currentTime).toBe(10);
  });

  it('does not restart on ended', () => {
    ctl.load({ markers: [], loop: { start: 10, end: 20 }, loopEnabled: true });
    ctl.attach();
    active = false;
    media.currentTime = 15;
    media.dispatchEvent(new Event('ended'));
    expect(media.currentTime).toBe(15);
    expect(media.play).not.toHaveBeenCalled();
    ctl.detach();
  });

  it('ignores new markers and loops', () => {
    active = false;
    media.currentTime = 5;
    ctl.addMarkerHere();
    ctl.cycleAB();
    ctl.setLoop(1, 9);
    expect(ctl.data.markers).toHaveLength(0);
    expect(ctl.pendingStart).toBeNull();
    expect(ctl.data.loop).toBeNull();
  });
});
