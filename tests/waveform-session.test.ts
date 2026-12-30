import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PeakStore } from '@/core/waveform/peaks';
import {
  SAMPLE_INTERVAL_MS,
  SAVE_DELAY_MS,
  WaveformSession,
  type PeakIO,
  type WaveMedia,
} from '@/core/waveform/session';

/** Analyser whose output is a constant loudness (0 to 1). */
function fakeAnalyser(level: { value: number }) {
  return {
    getByteTimeDomainData(buf: Uint8Array) {
      buf.fill(128);
      buf[0] = 128 + Math.round(level.value * 127);
    },
  } as unknown as AnalyserNode;
}

let media: WaveMedia & { currentTime: number; duration: number; paused: boolean };
let level: { value: number };
let io: PeakIO & { load: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
let updates: number;
let session: WaveformSession;

const tap = () => ({
  ensure: () =>
    Promise.resolve({ analyser: fakeAnalyser(level) } as unknown as Awaited<
      ReturnType<import('@/core/audio/tap').MediaTap['ensure']>
    >),
});

beforeEach(() => {
  vi.useFakeTimers();
  media = { currentTime: 0, duration: 60, paused: false };
  level = { value: 0.5 };
  io = { load: vi.fn(async () => null), save: vi.fn(async () => undefined) };
  updates = 0;
  session = new WaveformSession(media, tap(), io, () => updates++);
});

afterEach(() => {
  session.stop();
  vi.useRealTimers();
});

const tick = (n = 1) => vi.advanceTimersByTimeAsync(SAMPLE_INTERVAL_MS * n);

describe('WaveformSession', () => {
  it('records what it hears at the current time', async () => {
    session.setSong('yt:a');
    await session.start();
    media.currentTime = 10;
    await tick();
    expect(session.store?.coverage()).toBeGreaterThan(0);
    const index = Math.floor(10 / 0.2);
    expect(session.store?.data[index]).toBeGreaterThan(100);
  });

  it('does nothing while paused', async () => {
    session.setSong('yt:a');
    await session.start();
    media.paused = true;
    await tick(5);
    expect(session.store?.coverage()).toBe(0);
  });

  it('does nothing without a song key', async () => {
    await session.start();
    await tick(3);
    expect(session.store).toBeNull();
  });

  it('loads saved peaks and builds on them', async () => {
    const saved = new PeakStore(60);
    saved.record(30, 1);
    io.load.mockResolvedValueOnce(saved);
    session.setSong('yt:a');
    await session.start();
    expect(session.store).toBe(saved);
  });

  it('extends saved peaks when the media turns out longer', async () => {
    const saved = new PeakStore(30);
    saved.record(10, 1);
    io.load.mockResolvedValueOnce(saved);
    session.setSong('yt:a');
    await session.start();
    expect(session.store?.data).toHaveLength(Math.ceil(60 / 0.2));
    expect(session.store?.data[50]).toBe(255);
  });

  it('never truncates saved peaks', async () => {
    media.duration = 20; // early, too-short report while loading
    io.load.mockResolvedValueOnce(new PeakStore(300));
    session.setSong('yt:a');
    await session.start();
    expect(session.store?.data).toHaveLength(Math.ceil(300 / 0.2));
  });

  it('keeps what it heard when the reported duration grows', async () => {
    media.duration = 10;
    session.setSong('yt:a');
    await session.start();
    media.currentTime = 4;
    await tick();
    media.duration = 200;
    media.currentTime = 100;
    await tick();
    expect(session.store?.data).toHaveLength(Math.ceil(200 / 0.2));
    expect(session.store?.data[20]).toBeGreaterThan(0);
    expect(session.store?.data[500]).toBeGreaterThan(0);
  });

  it('does not record while inactive (ads)', async () => {
    let active = false;
    session.stop();
    session = new WaveformSession(
      media,
      tap(),
      io,
      () => updates++,
      () => active,
    );
    session.setSong('yt:a');
    await session.start();
    await tick(5);
    expect(session.store?.coverage()).toBe(0);
    active = true;
    await tick();
    expect(session.store?.coverage()).toBeGreaterThan(0);
  });

  it('saves after a delay, once', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick();
    expect(io.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(io.save).toHaveBeenCalledTimes(1);
    expect(io.save.mock.calls[0]?.[0]).toBe('yt:a');
  });

  it('saves the old song when the song changes', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick();
    session.setSong('yt:b');
    expect(io.save).toHaveBeenCalledWith('yt:a', expect.any(PeakStore));
    expect(session.store).toBeNull();
  });

  it('starts fresh for the next song', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick();
    session.setSong('yt:b');
    await tick(2);
    expect(io.load).toHaveBeenCalledWith('yt:b');
    expect(session.store?.coverage()).toBeGreaterThan(0);
  });

  it('stops sampling and flushes on stop', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick();
    session.stop();
    expect(io.save).toHaveBeenCalledTimes(1);
    const before = session.store?.coverage();
    media.currentTime = 40;
    await tick(5);
    expect(session.store?.coverage()).toBe(before);
  });

  it('waits for the duration to be known', async () => {
    media.duration = NaN;
    session.setSong('yt:a');
    await session.start();
    await tick(2);
    expect(session.store).toBeNull();
    media.duration = 60;
    await tick(2);
    expect(session.store).not.toBeNull();
  });
});
