import { chordName, type Chord } from './chords';
import type { KeyEstimate } from './key';
import { midiName, pitchClassName, wrapPitchClass } from './notes';

/** What has been worked out about the music at this moment. */
export interface HarmonyReadout {
  chord: Chord | null;
  key: KeyEstimate | null;
  /** Main pitch right now as a MIDI number (69 is A4), or null if no clear single note. */
  noteMidi: number | null;
}

export interface ReadoutText {
  chord: string;
  key: string;
  note: string;
}

export const emptyReadout = (): HarmonyReadout => ({ chord: null, key: null, noteMidi: null });

const keyText = (tonic: number, mode: string, unsure: boolean): string =>
  `${pitchClassName(tonic)} ${mode}${unsure ? '?' : ''}`;

/**
 * Display text. When the song is transposed by `shift` semitones, shows what you hear after
 * an arrow, e.g. "G major → A♭ major".
 */
export function formatReadout(readout: HarmonyReadout, shift = 0): ReadoutText {
  const s = Math.round(shift);
  const arrow = (original: string, shifted: string): string =>
    s === 0 ? original : `${original} → ${shifted}`;

  const { chord, key, noteMidi } = readout;
  return {
    chord: chord
      ? arrow(
          chordName(chord),
          chordName({ root: wrapPitchClass(chord.root + s), minor: chord.minor }),
        )
      : '–',
    key: key
      ? arrow(
          keyText(key.tonic, key.mode, key.confidence === 'low'),
          keyText(wrapPitchClass(key.tonic + s), key.mode, key.confidence === 'low'),
        )
      : 'listening…',
    note: noteMidi !== null ? arrow(midiName(noteMidi), midiName(noteMidi + s)) : '',
  };
}
