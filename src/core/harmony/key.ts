/** Krumhansl-Schmuckler key profiles: how much each note is expected in a major / minor key. */
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** Not enough heard before this to guess. */
export const MIN_KEY_SECONDS = 6;
/** Below this the guess is always shown as unsure. */
export const CONFIDENT_KEY_SECONDS = 20;
const MAX_SECONDS = 600;

export interface KeyEstimate {
  tonic: number;
  mode: 'major' | 'minor';
  confidence: 'low' | 'medium' | 'high';
}

function pearson(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i] ?? 0;
    mb += b[i] ?? 0;
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = (a[i] ?? 0) - ma;
    const y = (b[i] ?? 0) - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Best-fitting key for a 12-note profile built up over `seconds` of listening. */
export function estimateKey(profile: ArrayLike<number>, seconds: number): KeyEstimate | null {
  if (seconds < MIN_KEY_SECONDS) return null;
  let total = 0;
  for (let i = 0; i < 12; i++) total += profile[i] ?? 0;
  if (total <= 0) return null;

  const scores: { tonic: number; mode: 'major' | 'minor'; score: number }[] = [];
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = Array.from({ length: 12 }, (_, i) => profile[(tonic + i) % 12] ?? 0);
    scores.push({ tonic, mode: 'major', score: pearson(rotated, MAJOR_PROFILE) });
    scores.push({ tonic, mode: 'minor', score: pearson(rotated, MINOR_PROFILE) });
  }
  scores.sort((x, y) => y.score - x.score);
  const [best, second] = scores;
  if (!best || !second) return null;

  const margin = best.score - second.score;
  const confidence =
    seconds < CONFIDENT_KEY_SECONDS
      ? 'low'
      : margin >= 0.1
        ? 'high'
        : margin >= 0.04
          ? 'medium'
          : 'low';
  return { tonic: best.tonic, mode: best.mode, confidence };
}

/** Adds up what notes were heard across a whole song. */
export class KeyTracker {
  profile = new Float64Array(12);
  seconds = 0;

  /** Adds one frame. Each frame counts equally, so loud parts do not drown out quiet ones. */
  add(chroma: ArrayLike<number>, seconds: number): void {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += chroma[i] ?? 0;
    if (sum <= 0) return;
    for (let i = 0; i < 12; i++) this.profile[i] = (this.profile[i] ?? 0) + (chroma[i] ?? 0) / sum;
    this.seconds += seconds;
    if (this.seconds > MAX_SECONDS) {
      const scale = MAX_SECONDS / this.seconds;
      for (let i = 0; i < 12; i++) this.profile[i] = (this.profile[i] ?? 0) * scale;
      this.seconds = MAX_SECONDS;
    }
  }

  restore(profile: ArrayLike<number>, seconds: number): void {
    for (let i = 0; i < 12; i++) this.profile[i] = profile[i] ?? 0;
    this.seconds = seconds;
  }

  estimate(): KeyEstimate | null {
    return estimateKey(this.profile, this.seconds);
  }
}
