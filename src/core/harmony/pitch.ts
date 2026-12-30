export interface PitchResult {
  freq: number;
  /** 0 to 1: how clearly periodic the sound is. */
  clarity: number;
}

/**
 * Single-note pitch detection (the YIN method). Works for a voice or one instrument; on a
 * full mix there is usually no single pitch and it returns null.
 */
export function detectPitch(
  buf: Float32Array,
  sampleRate: number,
  minHz = 70,
  maxHz = 1100,
  threshold = 0.15,
): PitchResult | null {
  const half = Math.floor(buf.length / 2);
  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(half - 2, Math.floor(sampleRate / minHz));
  if (tauMax <= tauMin) return null;

  let energy = 0;
  for (let i = 0; i < buf.length; i++) energy += (buf[i] ?? 0) ** 2;
  if (Math.sqrt(energy / buf.length) < 0.01) return null; // too quiet

  const cmnd = new Float32Array(tauMax + 2);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let d = 0;
    for (let i = 0; i < half; i++) {
      const diff = (buf[i] ?? 0) - (buf[i + tau] ?? 0);
      d += diff * diff;
    }
    running += d;
    cmnd[tau] = running > 0 ? (d * tau) / running : 1;
  }

  let tau = tauMin;
  while (tau <= tauMax && (cmnd[tau] ?? 1) >= threshold) tau++;
  if (tau > tauMax) return null;
  while (tau + 1 <= tauMax && (cmnd[tau + 1] ?? 1) < (cmnd[tau] ?? 1)) tau++;

  // Refine between samples with a parabola through the three points around the dip.
  const a = cmnd[tau - 1] ?? 1;
  const b = cmnd[tau] ?? 1;
  const c = cmnd[tau + 1] ?? 1;
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (a - c) / (2 * denom) : 0;
  const refined = tau + Math.max(-1, Math.min(1, shift));
  return { freq: sampleRate / refined, clarity: Math.max(0, 1 - b) };
}
