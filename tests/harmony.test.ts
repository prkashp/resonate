import { describe, expect, it } from 'vitest';
import { createChromaMapper } from '@/core/harmony/chroma';
import { ChordTracker, chordName, matchChord, type Chord } from '@/core/harmony/chords';
import { formatReadout } from '@/core/harmony/format';
import { KeyTracker, estimateKey } from '@/core/harmony/key';
import { midiName, pitchClassName } from '@/core/harmony/notes';
import { detectPitch } from '@/core/harmony/pitch';
import { FFT_SIZE, SAMPLE_RATE, chordFreqs, sine, spectrumOf } from './synth';

const mapper = createChromaMapper(SAMPLE_RATE, FFT_SIZE);
const C = (root: number, minor = false): Chord => ({ root, minor });
const chromaOf = (chord: Chord) => mapper(spectrumOf(chordFreqs(chord))).values;

describe('note names', () => {
  it('names pitch classes', () => {
    expect(pitchClassName(0)).toBe('C');
    expect(pitchClassName(8)).toBe('A♭');
    expect(pitchClassName(-1)).toBe('B');
    expect(pitchClassName(14)).toBe('D');
  });
  it('names MIDI notes with octave', () => {
    expect(midiName(69)).toBe('A4');
    expect(midiName(60)).toBe('C4');
    expect(midiName(48)).toBe('C3');
  });
});

describe('chroma', () => {
  it('puts the strength of a C major chord on C, E and G', () => {
    const c = chromaOf(C(0));
    const top = Array.from(c)
      .map((v, i) => ({ v, i }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 3)
      .map((x) => x.i)
      .sort((a, b) => a - b);
    expect(top).toEqual([0, 4, 7]);
  });
  it('is empty for silence', () => {
    expect(mapper(new Float32Array(FFT_SIZE / 2)).peak).toBe(0);
  });
});

describe('chord matching', () => {
  it('recognises every major and minor triad', () => {
    for (let root = 0; root < 12; root++) {
      for (const minor of [false, true]) {
        const m = matchChord(chromaOf(C(root, minor)));
        expect(m && chordName(m.chord), `${chordName(C(root, minor))}`).toBe(
          chordName(C(root, minor)),
        );
        expect(m?.score).toBeGreaterThan(0.8);
      }
    }
  });
  it('scores flat noise low', () => {
    expect(matchChord(new Float32Array(12).fill(1))?.score).toBeLessThan(0.6);
  });
  it('has no answer for silence', () => expect(matchChord(new Float32Array(12))).toBeNull());
});

describe('ChordTracker', () => {
  const feed = (t: ChordTracker, chord: Chord, n: number) => {
    for (let i = 0; i < n; i++) t.push(chromaOf(chord));
  };

  it('settles on a steady chord', () => {
    const t = new ChordTracker();
    feed(t, C(0), 5);
    expect(chordName(t.current!)).toBe('C');
  });
  it('switches after the new chord has persisted', () => {
    const t = new ChordTracker();
    feed(t, C(0), 6);
    feed(t, C(7), 10);
    expect(chordName(t.current!)).toBe('G');
  });
  it('ignores a one-frame glitch', () => {
    const t = new ChordTracker();
    feed(t, C(0), 6);
    feed(t, C(7), 1);
    feed(t, C(0), 3);
    expect(chordName(t.current!)).toBe('C');
  });
  it('clears on silence', () => {
    const t = new ChordTracker();
    feed(t, C(0), 6);
    for (let i = 0; i < 4; i++) t.push(null);
    expect(t.current).toBeNull();
  });
});

describe('key estimation', () => {
  const profileOf = (chords: Chord[], repeats = 8) => {
    const k = new KeyTracker();
    for (let r = 0; r < repeats; r++) for (const c of chords) k.add(chromaOf(c), 1);
    return k;
  };

  it('finds C major from C F G Am', () => {
    const e = profileOf([C(0), C(5), C(7), C(9, true)]).estimate();
    expect([e?.tonic, e?.mode]).toEqual([0, 'major']);
  });
  it('finds A minor from Am Dm E Am', () => {
    const e = profileOf([C(9, true), C(2, true), C(4), C(9, true)]).estimate();
    expect([e?.tonic, e?.mode]).toEqual([9, 'minor']);
  });
  it('finds a flat key too: A♭ major from A♭ D♭ E♭ Fm', () => {
    const e = profileOf([C(8), C(1), C(3), C(5, true)]).estimate();
    expect([e?.tonic, e?.mode]).toEqual([8, 'major']);
  });
  it('will not guess before enough has been heard', () => {
    const k = new KeyTracker();
    k.add(chromaOf(C(0)), 3);
    expect(k.estimate()).toBeNull();
  });
  it('is unsure early and surer with more listening', () => {
    const early = profileOf([C(0), C(5), C(7), C(9, true)], 2).estimate(); // 8 seconds
    const late = profileOf([C(0), C(5), C(7), C(9, true)], 10).estimate(); // 40 seconds
    expect(early?.confidence).toBe('low');
    expect(late?.confidence).not.toBe('low');
  });
  it('returns null for no data', () => expect(estimateKey(new Float32Array(12), 60)).toBeNull());
  it('can be restored from saved data', () => {
    const a = profileOf([C(0), C(5), C(7), C(9, true)]);
    const b = new KeyTracker();
    b.restore(Array.from(a.profile), a.seconds);
    expect(b.estimate()).toEqual(a.estimate());
  });
  it('caps what it holds so long songs stay balanced', () => {
    const k = new KeyTracker();
    for (let i = 0; i < 2000; i++) k.add(chromaOf(C(0)), 1);
    expect(k.seconds).toBeLessThanOrEqual(600);
  });
});

describe('detectPitch', () => {
  it('finds the pitch of a sine', () => {
    for (const f of [110, 220, 440, 880]) {
      const r = detectPitch(sine(f, 2048), SAMPLE_RATE);
      expect(r?.freq).toBeCloseTo(f, 0);
      expect(r?.clarity).toBeGreaterThan(0.9);
    }
  });
  it('names the note', () => {
    const r = detectPitch(sine(220, 2048), SAMPLE_RATE);
    expect(midiName(69 + 12 * Math.log2(r!.freq / 440))).toBe('A3');
  });
  it('finds nothing in silence or very quiet sound', () => {
    expect(detectPitch(new Float32Array(2048), SAMPLE_RATE)).toBeNull();
    expect(detectPitch(sine(220, 2048, 0.001), SAMPLE_RATE)).toBeNull();
  });
  it('finds nothing in noise', () => {
    let seed = 1;
    const noise = Float32Array.from({ length: 2048 }, () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647 - 0.5) * 0.8;
    });
    const r = detectPitch(noise, SAMPLE_RATE);
    expect(r === null || r.clarity < 0.9).toBe(true);
  });
});

describe('formatReadout', () => {
  const readout = {
    chord: C(4, true),
    key: { tonic: 7, mode: 'major' as const, confidence: 'high' as const },
    noteMidi: 59,
  };
  it('shows plain text when not transposed', () => {
    expect(formatReadout(readout)).toEqual({ chord: 'Em', key: 'G major', note: 'B3' });
  });
  it('shows what you hear after an arrow when transposed', () => {
    expect(formatReadout(readout, 1)).toEqual({
      chord: 'Em → Fm',
      key: 'G major → A♭ major',
      note: 'B3 → C4',
    });
  });
  it('wraps around the octave', () => {
    expect(formatReadout(readout, 5).key).toBe('G major → C major');
    expect(formatReadout(readout, -8).key).toBe('G major → B major');
  });
  it('marks a low-confidence key with a question mark', () => {
    const r = { ...readout, key: { ...readout.key, confidence: 'low' as const } };
    expect(formatReadout(r).key).toBe('G major?');
  });
  it('has placeholders when nothing is known', () => {
    expect(formatReadout({ chord: null, key: null, noteMidi: null })).toEqual({
      chord: '–',
      key: 'listening…',
      note: '',
    });
  });
});
