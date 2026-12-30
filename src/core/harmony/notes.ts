/** Note names. Pitch class 0 is C. */
export const NOTE_NAMES = [
  'C',
  'C♯',
  'D',
  'E♭',
  'E',
  'F',
  'F♯',
  'G',
  'A♭',
  'A',
  'B♭',
  'B',
] as const;

export const wrapPitchClass = (pc: number): number => ((Math.round(pc) % 12) + 12) % 12;

export const pitchClassName = (pc: number): string => NOTE_NAMES[wrapPitchClass(pc)] ?? '';

export const freqToMidi = (freq: number): number => 69 + 12 * Math.log2(freq / 440);

/** Name with octave, e.g. 69 is A4. */
export function midiName(midi: number): string {
  const m = Math.round(midi);
  return `${pitchClassName(m)}${Math.floor(m / 12) - 1}`;
}
