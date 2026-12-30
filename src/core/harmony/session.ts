import type { TapGraph } from '../audio/tap';
import { decodeChords, encodeChords, type StoredHarmony } from '../storage/harmony';
import { ChordTrack } from './chord-track';
import { createChromaMapper } from './chroma';
import { ChordTracker } from './chords';
import { emptyReadout, type HarmonyReadout } from './format';
import { KeyTracker } from './key';
import { freqToMidi } from './notes';
import { detectPitch } from './pitch';

export const ANALYSIS_INTERVAL_MS = 100;
export const SAVE_DELAY_MS = 5000;
/** Peak magnitude below this (about -80 dB) is treated as silence. */
const SILENCE = 1e-4;
const PITCH_WINDOW = 2048;
const MIN_PITCH_CLARITY = 0.9;

export type HarmonyMedia = Pick<HTMLMediaElement, 'paused' | 'currentTime' | 'duration'>;

export interface HarmonyIO {
  load(key: string): Promise<StoredHarmony | null>;
  save(key: string, data: StoredHarmony): Promise<void>;
}

/** The parts of the audio tap this needs, so tests can fake them. */
export interface HarmonyGraph {
  ctx: Pick<TapGraph['ctx'], 'sampleRate'>;
  harmony: Pick<
    AnalyserNode,
    'fftSize' | 'frequencyBinCount' | 'getFloatFrequencyData' | 'getFloatTimeDomainData'
  >;
}

/**
 * Listens to a song as it plays and works out the current chord, the key so far, and the
 * main note. All of it is a best guess from what has been heard. Only runs while started,
 * and only does work while the media is playing.
 */
export class HarmonySession {
  readout: HarmonyReadout = emptyReadout();
  /** Which chord was heard when, across the song so far. */
  track: ChordTrack | null = null;

  private key: string | null = null;
  private running = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private dirty = false;
  private chords = new ChordTracker();
  private keys = new KeyTracker();
  private lastMidi: number | null = null;
  private loadToken = 0;

  constructor(
    private readonly media: HarmonyMedia,
    private readonly tap: { ensure(): Promise<HarmonyGraph | null> },
    private readonly io: HarmonyIO,
    private readonly onUpdate: () => void,
    /** Return false while something else (like an ad) is playing, so it is not analysed. */
    private readonly isActive: () => boolean = () => true,
  ) {}

  /** Call when the song changes (or becomes known). */
  setSong(key: string | null): void {
    if (key === this.key) return;
    this.flush();
    this.key = key;
    this.chords.reset();
    this.keys = new KeyTracker();
    this.track = null;
    this.lastMidi = null;
    this.dirty = false;
    this.refresh();
    const token = ++this.loadToken;
    if (key) {
      void this.io
        .load(key)
        .then((saved) => {
          if (saved && token === this.loadToken) {
            this.keys.restore(saved.profile, saved.seconds);
            const savedTrack = decodeChords(saved.chords);
            if (savedTrack) {
              // Anything heard while loading wins; the saved history fills the gaps.
              const live = this.track;
              if (live) {
                this.track = live.grown(savedTrack.duration);
                this.track.mergeFrom(savedTrack);
              } else {
                this.track = savedTrack.grown(this.media.duration);
              }
            }
            this.refresh();
          }
        })
        .catch(() => undefined);
    }
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const graph = await this.tap.ensure();
    if (!this.running || !graph) return;

    const { harmony, ctx } = graph;
    const mapper = createChromaMapper(ctx.sampleRate, harmony.fftSize);
    const freq = new Float32Array(harmony.frequencyBinCount);
    const mags = new Float32Array(harmony.frequencyBinCount);
    const time = new Float32Array(harmony.fftSize);

    this.timer = setInterval(() => {
      if (this.media.paused || !this.isActive()) return;

      harmony.getFloatFrequencyData(freq);
      for (let i = 0; i < freq.length; i++) mags[i] = 10 ** ((freq[i] ?? -Infinity) / 20);
      const chroma = mapper(mags);
      const sounding = chroma.peak > SILENCE;

      const chord = this.chords.push(sounding ? chroma.values : null);
      if (Number.isFinite(this.media.duration) && this.media.duration > 0) {
        this.track = (this.track ?? new ChordTrack(this.media.duration)).grown(this.media.duration);
        if (this.track.record(this.media.currentTime, chord)) this.onUpdate();
      }
      if (sounding) {
        this.keys.add(chroma.values, ANALYSIS_INTERVAL_MS / 1000);
        this.dirty = true;
        this.saveTimer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
      }

      let midi: number | null = null;
      if (sounding) {
        harmony.getFloatTimeDomainData(time);
        const pitch = detectPitch(time.subarray(time.length - PITCH_WINDOW), ctx.sampleRate);
        if (pitch && pitch.clarity >= MIN_PITCH_CLARITY) midi = Math.round(freqToMidi(pitch.freq));
      }
      // Only show a note once it has been heard twice in a row, to avoid flicker.
      const noteMidi = midi !== null && midi === this.lastMidi ? midi : null;
      this.lastMidi = midi;

      this.refresh(noteMidi);
    }, ANALYSIS_INTERVAL_MS);
  }

  stop(): void {
    this.running = false;
    clearInterval(this.timer);
    this.timer = undefined;
    this.flush();
  }

  flush(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.dirty && this.key) {
      this.dirty = false;
      const data: StoredHarmony = {
        v: 1,
        profile: Array.from(this.keys.profile),
        seconds: this.keys.seconds,
      };
      if (this.track && this.track.heardCount() > 0) data.chords = encodeChords(this.track);
      void this.io.save(this.key, data);
    }
  }

  /** Recomputes the readout and tells the UI if anything visible changed. */
  private refresh(noteMidi: number | null = null): void {
    const next: HarmonyReadout = {
      chord: this.chords.current,
      key: this.keys.estimate(),
      noteMidi,
    };
    const prev = this.readout;
    this.readout = next;
    const same =
      prev.chord?.root === next.chord?.root &&
      prev.chord?.minor === next.chord?.minor &&
      prev.key?.tonic === next.key?.tonic &&
      prev.key?.mode === next.key?.mode &&
      prev.key?.confidence === next.key?.confidence &&
      prev.noteMidi === next.noteMidi;
    if (!same) this.onUpdate();
  }
}
