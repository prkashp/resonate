import { describe, expect, it } from 'vitest';
import { BUCKET_SECONDS, PeakStore, dequantize, peakOf, quantize } from '@/core/waveform/peaks';
import { decodePeaks, encodePeaks } from '@/core/storage/waveform';

describe('peakOf', () => {
  it('is 0 for silence', () => expect(peakOf(new Uint8Array(64).fill(128))).toBe(0));
  it('finds the loudest sample either side of silence', () => {
    expect(peakOf(Uint8Array.from([128, 128 + 64, 128 - 32]))).toBeCloseTo(0.5);
    expect(peakOf(Uint8Array.from([128, 128 - 128]))).toBe(1);
  });
  it('is 0 for no data', () => expect(peakOf(new Uint8Array(0))).toBe(0));
});

describe('quantize', () => {
  it('never uses 0, which means "not heard"', () => expect(quantize(0)).toBe(1));
  it('maps 1 to 255', () => expect(quantize(1)).toBe(255));
  it('round-trips closely', () => expect(dequantize(quantize(0.37))).toBeCloseTo(0.37, 2));
  it('clamps', () => {
    expect(quantize(5)).toBe(255);
    expect(quantize(-1)).toBe(1);
  });
});

describe('PeakStore', () => {
  it('sizes itself from the duration', () => {
    expect(new PeakStore(10).data).toHaveLength(Math.ceil(10 / BUCKET_SECONDS));
    expect(new PeakStore(NaN).data).toHaveLength(0);
  });

  it('records into the right bucket and keeps the loudest', () => {
    const s = new PeakStore(10);
    expect(s.record(1.0, 0.5)).toBe(true);
    expect(s.record(1.05, 0.2)).toBe(false); // same bucket, quieter
    expect(s.record(1.1, 0.9)).toBe(true); // same bucket, louder
    expect(dequantize(s.data[5] ?? 0)).toBeCloseTo(0.9, 2);
  });

  it('ignores times outside the song', () => {
    const s = new PeakStore(10);
    expect(s.record(-1, 1)).toBe(false);
    expect(s.record(10.5, 1)).toBe(false);
    expect(s.record(NaN, 1)).toBe(false);
  });

  it('reports coverage', () => {
    const s = new PeakStore(10);
    expect(s.coverage()).toBe(0);
    for (let t = 0; t < 5; t += BUCKET_SECONDS) s.record(t, 0.5);
    expect(s.coverage()).toBeCloseTo(0.5, 1);
  });

  it('builds pixel columns, with -1 where nothing was heard', () => {
    const s = new PeakStore(10);
    for (let t = 0; t < 5; t += BUCKET_SECONDS) s.record(t, 1);
    const cols = s.columns(10);
    expect(cols).toHaveLength(10);
    expect(cols[0]).toBe(1);
    expect(cols[4]).toBe(1);
    expect(cols[9]).toBe(-1);
  });

  it('grows without moving data, and never shrinks', () => {
    const s = new PeakStore(10);
    s.record(4, 0.8);
    const bigger = s.grown(100);
    expect(bigger.data).toHaveLength(500);
    expect(bigger.data[20]).toBe(s.data[20]);
    expect(bigger.duration).toBe(100);
    expect(bigger.grown(5)).toBe(bigger);
  });

  it('lines columns up with a different duration than it was built for', () => {
    const s = new PeakStore(100);
    s.record(10, 1); // 10% of a 100s song
    const cols = s.columns(100, 100);
    expect(cols[10]).toBe(1);
    // Same store viewed as a 200s song: the same moment is now at 5%.
    expect(s.columns(100, 200)[5]).toBe(1);
  });

  it('shows -1 for columns beyond what the store covers', () => {
    const s = new PeakStore(10);
    s.record(1, 1);
    expect(s.columns(10, 100).at(-1)).toBe(-1);
  });

  it('takes the loudest bucket when many fall in one column', () => {
    const s = new PeakStore(10);
    s.record(0.0, 0.1);
    s.record(1.0, 1);
    expect(s.columns(1)[0]).toBe(1);
  });
});

describe('peak storage encoding', () => {
  it('round-trips', () => {
    const s = new PeakStore(30);
    s.record(3, 0.7);
    s.record(20, 0.2);
    const back = decodePeaks(encodePeaks(s));
    expect(back?.duration).toBe(30);
    expect(Array.from(back?.data ?? [])).toEqual(Array.from(s.data));
  });

  it('round-trips a long song', () => {
    const s = new PeakStore(3 * 3600);
    s.record(5000, 1);
    expect(decodePeaks(encodePeaks(s))?.data[25000]).toBe(255);
  });

  it('rejects bad records', () => {
    expect(decodePeaks(null)).toBeNull();
    expect(decodePeaks({ v: 2, duration: 10, data: '' })).toBeNull();
    expect(decodePeaks({ v: 1, duration: 10, data: 'not base64!!' })).toBeNull();
    expect(decodePeaks({ v: 1, duration: 10, data: btoa('short') })).toBeNull();
    expect(decodePeaks({ v: 1, duration: 0, data: '' })).toBeNull();
  });
});
