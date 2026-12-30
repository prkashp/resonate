/** Loudness history of a song, one value per fixed slice of time. Pure, so it is easy to test. */

export const BUCKET_SECONDS = 0.2;

/** Loudest sample in an analyser's byte time-domain data (128 is silence), from 0 to 1. */
export function peakOf(bytes: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < bytes.length; i++) {
    const v = Math.abs((bytes[i] ?? 128) - 128);
    if (v > max) max = v;
  }
  return Math.min(1, max / 128);
}

/** Stored values: 0 means "not heard yet", 1 to 255 is loudness. */
export function quantize(peak: number): number {
  return 1 + Math.round(Math.min(1, Math.max(0, peak)) * 254);
}

export function dequantize(value: number): number {
  return value <= 0 ? 0 : (value - 1) / 254;
}

export class PeakStore {
  readonly data: Uint8Array;

  constructor(
    readonly duration: number,
    data?: Uint8Array,
  ) {
    const size = PeakStore.bucketCount(duration);
    this.data = data && data.length === size ? data : new Uint8Array(size);
  }

  static bucketCount(duration: number): number {
    return Number.isFinite(duration) && duration > 0 ? Math.ceil(duration / BUCKET_SECONDS) : 0;
  }

  /**
   * A store long enough for `duration`, keeping everything recorded so far. Buckets are tied
   * to absolute time, so growing never moves data. Never shrinks. Browsers often report a
   * too-short duration while a video is still loading, so the length can change.
   */
  grown(duration: number): PeakStore {
    const size = PeakStore.bucketCount(duration);
    if (size <= this.data.length) return this;
    const data = new Uint8Array(size);
    data.set(this.data);
    return new PeakStore(Math.max(duration, this.duration), data);
  }

  /** Records what was heard at `time`. Returns true if anything changed. */
  record(time: number, peak: number): boolean {
    const i = Math.floor(time / BUCKET_SECONDS);
    if (!(i >= 0 && i < this.data.length)) return false;
    const q = quantize(peak);
    if (q <= (this.data[i] ?? 0)) return false;
    this.data[i] = q;
    return true;
  }

  /** Fraction of the song heard so far, 0 to 1. */
  coverage(): number {
    if (this.data.length === 0) return 0;
    let known = 0;
    for (const v of this.data) if (v > 0) known++;
    return known / this.data.length;
  }

  /**
   * One value per pixel column across `duration` seconds: loudness 0 to 1, or -1 where
   * that part has not been heard yet.
   */
  columns(width: number, duration = this.duration): Float32Array {
    const out = new Float32Array(Math.max(0, Math.floor(width))).fill(-1);
    const n = this.data.length;
    if (n === 0 || !(duration > 0)) return out;
    for (let x = 0; x < out.length; x++) {
      const i0 = Math.floor(((x / out.length) * duration) / BUCKET_SECONDS);
      if (i0 >= n) break;
      const i1 = Math.min(
        n - 1,
        Math.max(i0, Math.ceil((((x + 1) / out.length) * duration) / BUCKET_SECONDS) - 1),
      );
      let best = 0;
      for (let i = i0; i <= i1; i++) best = Math.max(best, this.data[i] ?? 0);
      if (best > 0) out[x] = dequantize(best);
    }
    return out;
  }
}
