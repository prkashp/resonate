/** Pure helpers for pitch/speed maths. Kept free of browser APIs so they are easy to test. */

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 4;
export const SEMITONES_MIN = -12;
export const SEMITONES_MAX = 12;
export const CENTS_MIN = -100;
export const CENTS_MAX = 100;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Pitch ratio for a shift in semitones plus cents (equal temperament). */
export function pitchRatio(semitones: number, cents = 0): number {
  return 2 ** ((semitones + cents / 100) / 12);
}

export function clampSpeed(speed: number): number {
  return clamp(speed, SPEED_MIN, SPEED_MAX);
}

export function clampSemitones(semitones: number): number {
  return clamp(Math.round(semitones), SEMITONES_MIN, SEMITONES_MAX);
}

export function clampCents(cents: number): number {
  return clamp(Math.round(cents), CENTS_MIN, CENTS_MAX);
}

/** True when the settings would change nothing, so no Web Audio graph is needed. */
export function isNeutralPitch(semitones: number, cents: number): boolean {
  return semitones === 0 && cents === 0;
}
