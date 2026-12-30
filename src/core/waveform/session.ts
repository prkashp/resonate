import type { MediaTap } from '../audio/tap';
import { PeakStore, peakOf } from './peaks';

export const SAMPLE_INTERVAL_MS = 40;
export const SAVE_DELAY_MS = 5000;

export type WaveMedia = Pick<HTMLMediaElement, 'currentTime' | 'duration' | 'paused'>;

export interface PeakIO {
  load(key: string): Promise<PeakStore | null>;
  save(key: string, store: PeakStore): Promise<void>;
}

/**
 * Builds up a song's waveform from what is heard while it plays, and remembers it.
 * Sampling only runs while started, and only does work while the media is playing.
 */
export class WaveformSession {
  store: PeakStore | null = null;

  private key: string | null = null;
  private running = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private dirty = false;
  private preparing = false;
  private readonly buffer = new Uint8Array(1024);

  constructor(
    private readonly media: WaveMedia,
    private readonly tap: Pick<MediaTap, 'ensure'>,
    private readonly io: PeakIO,
    private readonly onUpdate: () => void,
    /** Return false while something else (like an ad) is playing, so it is not recorded. */
    private readonly isActive: () => boolean = () => true,
  ) {}

  /** Call when the song changes (or becomes known). */
  setSong(key: string | null): void {
    if (key === this.key) return;
    this.flush();
    this.key = key;
    this.store = null;
    this.dirty = false;
    this.onUpdate();
    if (this.running) void this.prepare();
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const graph = await this.tap.ensure();
    if (!this.running) return;
    if (!graph) {
      this.onUpdate();
      return;
    }
    await this.prepare();
    if (!this.running) return;
    this.timer = setInterval(() => this.sample(graph.analyser), SAMPLE_INTERVAL_MS);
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
    if (this.dirty && this.key && this.store) {
      this.dirty = false;
      void this.io.save(this.key, this.store);
    }
  }

  /** Makes sure `store` exists, loading saved data if there is some, and is long enough. */
  private async prepare(): Promise<void> {
    const duration = this.media.duration;
    if (!this.key || !Number.isFinite(duration) || duration <= 0) return;
    if (this.store) {
      this.store = this.store.grown(duration);
      return;
    }
    if (this.preparing) return;
    this.preparing = true;
    const key = this.key;
    try {
      const saved = await this.io.load(key);
      if (this.key !== key) return;
      this.store = (saved ?? new PeakStore(duration)).grown(this.media.duration);
      this.onUpdate();
    } finally {
      this.preparing = false;
    }
  }

  private sample(analyser: Pick<AnalyserNode, 'getByteTimeDomainData'>): void {
    if (this.media.paused || !this.isActive()) return;
    if (!this.store) {
      void this.prepare(); // duration may not have been known at start
      return;
    }
    this.store = this.store.grown(this.media.duration); // the reported length can grow while loading
    analyser.getByteTimeDomainData(this.buffer);
    if (!this.store.record(this.media.currentTime, peakOf(this.buffer))) return;
    this.dirty = true;
    this.saveTimer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
    this.onUpdate();
  }
}
