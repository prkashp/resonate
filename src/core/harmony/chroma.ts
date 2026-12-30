import { wrapPitchClass } from './notes';

/** Range used to judge harmony. Below this, notes are too close together to tell apart. */
export const CHROMA_MIN_HZ = 130;
export const CHROMA_MAX_HZ = 2000;

export interface Chroma {
  /** Strength of each of the 12 notes (C first), summed over all octaves. */
  values: Float32Array;
  /** Loudest bin in range, to tell music from silence. */
  peak: number;
}

/**
 * Builds a function that turns a spectrum (linear magnitudes, one per FFT bin) into a
 * 12-note "chromagram". Only spectral peaks count, which keeps it sharp and ignores noise.
 */
export function createChromaMapper(sampleRate: number, fftSize: number) {
  const bins = fftSize / 2;
  const binHz = sampleRate / fftSize;
  const lo = Math.max(1, Math.ceil(CHROMA_MIN_HZ / binHz));
  const hi = Math.min(bins - 2, Math.floor(CHROMA_MAX_HZ / binHz));
  const noteOfBin = new Int8Array(bins);
  for (let i = lo; i <= hi; i++) {
    noteOfBin[i] = wrapPitchClass(69 + 12 * Math.log2((i * binHz) / 440));
  }

  return (mags: ArrayLike<number>, out: Float32Array = new Float32Array(12)): Chroma => {
    out.fill(0);
    let peak = 0;
    for (let i = lo; i <= hi; i++) peak = Math.max(peak, mags[i] ?? 0);
    if (peak <= 0) return { values: out, peak: 0 };
    const floor = peak * 0.02;
    for (let i = lo; i <= hi; i++) {
      const m = mags[i] ?? 0;
      if (m >= floor && m >= (mags[i - 1] ?? 0) && m > (mags[i + 1] ?? 0)) {
        const note = noteOfBin[i] ?? 0;
        out[note] = (out[note] ?? 0) + m;
      }
    }
    return { values: out, peak };
  };
}
