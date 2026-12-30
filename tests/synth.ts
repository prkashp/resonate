/** Helpers that build artificial sound with a known answer, for testing the analysis. */
import type { Chord } from '@/core/harmony/chords';

export const SAMPLE_RATE = 48000;
export const FFT_SIZE = 16384;

export const midiToFreq = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Frequencies of a triad, root in the octave starting at C3 (MIDI 48). */
export function chordFreqs(chord: Chord, octaveBase = 48): number[] {
  const root = octaveBase + chord.root;
  return [root, root + (chord.minor ? 3 : 4), root + 7].map(midiToFreq);
}

/** A magnitude spectrum with a peak at each note and its first few harmonics. */
export function spectrumOf(freqs: number[], harmonics = 4): Float32Array {
  const bins = FFT_SIZE / 2;
  const binHz = SAMPLE_RATE / FFT_SIZE;
  const mags = new Float32Array(bins);
  for (const f of freqs) {
    for (let h = 1; h <= harmonics; h++) {
      const bin = Math.round((f * h) / binHz);
      if (bin >= 1 && bin < bins - 1) {
        mags[bin] = (mags[bin] ?? 0) + 1 / h;
        mags[bin - 1] = Math.max(mags[bin - 1] ?? 0, 0.2 / h); // leakage, smaller than the peak
        mags[bin + 1] = Math.max(mags[bin + 1] ?? 0, 0.2 / h);
      }
    }
  }
  return mags;
}

export const toDb = (mags: Float32Array): Float32Array =>
  mags.map((m) => (m > 0 ? 20 * Math.log10(m) : -Infinity));

export function sine(freq: number, length: number, amp = 0.5): Float32Array {
  return Float32Array.from(
    { length },
    (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE),
  );
}
