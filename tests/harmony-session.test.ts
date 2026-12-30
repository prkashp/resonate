import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chordName, type Chord } from '@/core/harmony/chords';
import { formatReadout } from '@/core/harmony/format';
import {
  ANALYSIS_INTERVAL_MS,
  HarmonySession,
  SAVE_DELAY_MS,
  type HarmonyGraph,
  type HarmonyIO,
} from '@/core/harmony/session';
import { sanitizeHarmony } from '@/core/storage/harmony';
import { FFT_SIZE, SAMPLE_RATE, chordFreqs, sine, spectrumOf, toDb } from './synth';

/** An analyser that plays back whatever chord we tell it to. */
function fakeGraph(state: { chord: Chord | null; note: number | null }): HarmonyGraph {
  return {
    ctx: { sampleRate: SAMPLE_RATE },
    harmony: {
      fftSize: FFT_SIZE,
      frequencyBinCount: FFT_SIZE / 2,
      getFloatFrequencyData(out: Float32Array) {
        out.set(
          state.chord
            ? toDb(spectrumOf(chordFreqs(state.chord)))
            : new Float32Array(out.length).fill(-Infinity),
        );
      },
      getFloatTimeDomainData(out: Float32Array) {
        out.fill(0);
        if (state.note !== null) out.set(sine(state.note, out.length));
      },
    },
  };
}

let media: { paused: boolean; currentTime: number; duration: number };
let state: { chord: Chord | null; note: number | null };
let io: HarmonyIO & { load: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
let updates: number;
let session: HarmonySession;

const build = (isActive?: () => boolean) =>
  new HarmonySession(
    media,
    { ensure: async () => fakeGraph(state) },
    io,
    () => updates++,
    isActive,
  );
const tick = (n = 1) => vi.advanceTimersByTimeAsync(ANALYSIS_INTERVAL_MS * n);

beforeEach(() => {
  vi.useFakeTimers();
  media = { paused: false, currentTime: 0, duration: 300 };
  state = { chord: { root: 0, minor: false }, note: null };
  io = { load: vi.fn(async () => null), save: vi.fn(async () => undefined) };
  updates = 0;
  session = build();
});
afterEach(() => {
  session.stop();
  vi.useRealTimers();
});

describe('HarmonySession', () => {
  it('reports the chord it hears', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick(6);
    expect(session.readout.chord && chordName(session.readout.chord)).toBe('C');
    expect(updates).toBeGreaterThan(0);
  });

  it('follows chord changes', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick(6);
    state.chord = { root: 9, minor: true };
    await tick(8);
    expect(chordName(session.readout.chord!)).toBe('Am');
  });

  it('works out the key after listening for a while', async () => {
    session.setSong('yt:a');
    await session.start();
    const progression: Chord[] = [
      { root: 0, minor: false },
      { root: 5, minor: false },
      { root: 7, minor: false },
      { root: 9, minor: true },
    ];
    expect(session.readout.key).toBeNull();
    for (let i = 0; i < 40; i++) {
      state.chord = progression[i % 4]!;
      await tick(10); // 1 second per chord
    }
    expect(formatReadout(session.readout).key).toMatch(/^C major/);
  });

  it('shows the note of a clear single pitch, once heard twice in a row', async () => {
    state.note = 220;
    session.setSong('yt:a');
    await session.start();
    await tick(1);
    expect(session.readout.noteMidi).toBeNull();
    await tick(2);
    expect(formatReadout(session.readout).note).toBe('A3');
  });

  it('does nothing while paused', async () => {
    media.paused = true;
    session.setSong('yt:a');
    await session.start();
    await tick(10);
    expect(session.readout.chord).toBeNull();
  });

  it('does nothing while inactive (ads)', async () => {
    session.stop();
    let active = false;
    session = build(() => active);
    session.setSong('yt:a');
    await session.start();
    await tick(10);
    expect(session.readout.chord).toBeNull();
    active = true;
    await tick(6);
    expect(session.readout.chord).not.toBeNull();
  });

  it('hears silence as no chord', async () => {
    state.chord = null;
    session.setSong('yt:a');
    await session.start();
    await tick(10);
    expect(session.readout.chord).toBeNull();
  });

  it('saves what it learned, after a delay', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick(5);
    expect(io.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(io.save).toHaveBeenCalledTimes(1);
    const [key, data] = io.save.mock.calls[0]!;
    expect(key).toBe('yt:a');
    expect(sanitizeHarmony(data)).not.toBeNull();
  });

  it('starts from saved knowledge of the song', async () => {
    const saved = {
      v: 1,
      profile: [6, 0, 2, 0, 4, 3, 0, 5, 0, 2, 0, 1].map((x) => x + 0.1),
      seconds: 90,
    };
    io.load.mockResolvedValueOnce(saved);
    session.setSong('yt:a');
    await vi.advanceTimersByTimeAsync(1);
    expect(session.readout.key).not.toBeNull();
  });

  it('forgets everything when the song changes, saving the old one first', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick(8);
    session.setSong('yt:b');
    expect(io.save).toHaveBeenCalledWith('yt:a', expect.objectContaining({ v: 1 }));
    expect(session.readout.chord).toBeNull();
    expect(session.readout.key).toBeNull();
  });

  it('stops listening and saves on stop', async () => {
    session.setSong('yt:a');
    await session.start();
    await tick(5);
    session.stop();
    expect(io.save).toHaveBeenCalledTimes(1);
    state.chord = { root: 2, minor: false };
    await tick(10);
    expect(session.readout.chord && chordName(session.readout.chord)).toBe('C');
  });
});

describe('chord history', () => {
  it('records which chord was heard when', async () => {
    session.setSong('yt:a');
    await session.start();
    for (const [chord, at] of [
      [{ root: 0, minor: false }, 10],
      [{ root: 7, minor: false }, 20],
    ] as const) {
      state.chord = chord;
      media.currentTime = at;
      await tick(8);
    }
    const names = session.track?.segments().map((s) => chordName(s.chord));
    expect(names).toEqual(['C', 'G']);
  });

  it('does not record while paused or during ads', async () => {
    let active = false;
    session.stop();
    session = build(() => active);
    session.setSong('yt:a');
    await session.start();
    await tick(8);
    expect(session.track?.heardCount() ?? 0).toBe(0);
    active = true;
    media.currentTime = 5;
    await tick(8);
    expect(session.track?.heardCount()).toBeGreaterThan(0);
  });

  it('saves the chord history with the key', async () => {
    session.setSong('yt:a');
    await session.start();
    media.currentTime = 10;
    await tick(8);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    const saved = sanitizeHarmony(io.save.mock.calls[0]![1]);
    expect(saved?.chords).toBeDefined();
  });

  it("brings back a song's saved chords", async () => {
    const { ChordTrack } = await import('@/core/harmony/chord-track');
    const { encodeChords } = await import('@/core/storage/harmony');
    const track = new ChordTrack(300);
    track.record(40, { root: 9, minor: true });
    io.load.mockResolvedValueOnce({
      v: 1,
      profile: Array(12).fill(1),
      seconds: 30,
      chords: encodeChords(track),
    });
    session.setSong('yt:a');
    await vi.advanceTimersByTimeAsync(1);
    expect(session.track?.segments().map((s) => chordName(s.chord))).toEqual(['Am']);
  });

  it('starts empty for the next song', async () => {
    session.setSong('yt:a');
    await session.start();
    media.currentTime = 10;
    await tick(8);
    session.setSong('yt:b');
    expect(session.track).toBeNull();
  });
});

describe('sanitizeHarmony', () => {
  const good = { v: 1, profile: Array(12).fill(1), seconds: 30 };
  it('accepts a valid record', () => expect(sanitizeHarmony(good)).toEqual(good));
  it('rejects bad records', () => {
    for (const bad of [
      null,
      5,
      { ...good, v: 2 },
      { ...good, profile: [1, 2] },
      { ...good, profile: Array(12).fill('x') },
      { ...good, profile: Array(12).fill(-1) },
      { ...good, seconds: 0 },
      { ...good, seconds: NaN },
    ]) {
      expect(sanitizeHarmony(bad)).toBeNull();
    }
  });
});
