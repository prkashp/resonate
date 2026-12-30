import { emptySongData, type SongData } from '../storage/song-data';
import {
  addMarker,
  loopWrapTarget,
  makeLoop,
  nextMarker,
  previousBoundary,
  sectionLoop,
} from './loop';

/** The subset of HTMLMediaElement the controller needs, so tests can fake it. */
export type LoopMedia = Pick<
  HTMLMediaElement,
  'currentTime' | 'duration' | 'paused' | 'play' | 'addEventListener' | 'removeEventListener'
>;

/**
 * Keeps a media element inside its A-B loop and manages markers.
 * The check runs only while the loop is enabled and the media is playing.
 */
export class LoopController {
  data: SongData = emptySongData();
  /** Set after the first A-B press, until the second press sets the end. */
  pendingStart: number | null = null;

  private raf = 0;
  private attached = false;

  constructor(
    private readonly media: LoopMedia,
    private readonly onChange: () => void,
    private readonly newId: () => string = () => crypto.randomUUID(),
    /** Return false while something else (like an ad) is playing: no looping, no new marks. */
    private readonly isActive: () => boolean = () => true,
  ) {}

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    for (const type of ['play', 'playing', 'seeking']) this.media.addEventListener(type, this.wake);
    this.media.addEventListener('timeupdate', this.check); // keeps working in background tabs
    this.media.addEventListener('ended', this.onEnded);
    this.wake();
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    for (const type of ['play', 'playing', 'seeking']) {
      this.media.removeEventListener(type, this.wake);
    }
    this.media.removeEventListener('timeupdate', this.check);
    this.media.removeEventListener('ended', this.onEnded);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Replaces all state, e.g. when the user navigates to another song. */
  load(data: SongData): void {
    this.data = data;
    this.pendingStart = null;
    this.wake();
  }

  /** Jumps back to the loop start if playback has passed the end. Public for tests. */
  check = (): void => {
    if (!this.isActive()) return;
    const target = loopWrapTarget(this.media.currentTime, this.data.loop, this.data.loopEnabled);
    if (target !== null) this.media.currentTime = target;
  };

  // ---- A-B loop -----------------------------------------------------------

  /** First press sets A, second sets B and starts looping, third clears. */
  cycleAB(): void {
    if (!this.isActive()) return;
    if (this.data.loop) {
      this.data.loop = null;
      this.data.loopEnabled = false;
      this.pendingStart = null;
    } else if (this.pendingStart === null) {
      this.pendingStart = this.media.currentTime;
    } else {
      const loop = makeLoop(this.pendingStart, this.media.currentTime);
      this.pendingStart = null;
      if (loop) {
        this.data.loop = loop;
        this.data.loopEnabled = true;
      }
    }
    this.changed();
  }

  toggleEnabled(): void {
    const { loop } = this.data;
    if (!loop) return;
    this.data.loopEnabled = !this.data.loopEnabled;
    const t = this.media.currentTime;
    if (this.data.loopEnabled && (t >= loop.end || t < loop.start))
      this.media.currentTime = loop.start;
    this.changed();
  }

  /** Sets the loop directly (e.g. by dragging on the timeline) and turns it on. */
  setLoop(a: number, b: number): void {
    if (!this.isActive()) return;
    const loop = makeLoop(a, b);
    if (!loop) return;
    this.data.loop = loop;
    this.data.loopEnabled = true;
    this.pendingStart = null;
    this.changed();
  }

  clearLoop(): void {
    this.data.loop = null;
    this.data.loopEnabled = false;
    this.pendingStart = null;
    this.changed();
  }

  // ---- Markers ------------------------------------------------------------

  addMarkerHere(): void {
    if (!this.isActive()) return;
    this.data.markers = addMarker(this.data.markers, this.media.currentTime, this.newId());
    this.changed();
  }

  removeMarker(id: string): void {
    this.data.markers = this.data.markers.filter((m) => m.id !== id);
    this.changed();
  }

  renameMarker(id: string, label: string): void {
    const marker = this.data.markers.find((m) => m.id === id);
    if (!marker) return;
    marker.label = label.trim().slice(0, 80);
    this.changed();
  }

  goToMarker(id: string): void {
    const marker = this.data.markers.find((m) => m.id === id);
    if (marker) this.seek(marker.time);
  }

  /** Loops from this marker to the next one (or the end of the media). */
  loopSection(id: string): void {
    const loop = sectionLoop(this.data.markers, id, this.media.duration);
    if (!loop) return;
    this.data.loop = loop;
    this.data.loopEnabled = true;
    this.pendingStart = null;
    this.media.currentTime = loop.start;
    this.changed();
  }

  previous(): void {
    this.seek(previousBoundary(this.data.markers, this.media.currentTime));
  }

  next(): void {
    const marker = nextMarker(this.data.markers, this.media.currentTime);
    if (marker) this.seek(marker.time);
  }

  seek(time: number): void {
    const max = Number.isFinite(this.media.duration) ? this.media.duration : time;
    this.media.currentTime = Math.min(Math.max(0, time), max);
  }

  // ---- internals ----------------------------------------------------------

  private changed(): void {
    this.wake();
    this.onChange();
  }

  private readonly onEnded = (): void => {
    if (!this.isActive()) return;
    const { loop, loopEnabled } = this.data;
    if (loop && loopEnabled) {
      this.media.currentTime = loop.start;
      void this.media.play().catch(() => undefined);
    }
  };

  /** Runs the frame-accurate check only while it can matter. */
  private readonly wake = (): void => {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!this.attached || !this.data.loopEnabled || !this.data.loop || this.media.paused) return;
    const frame = (): void => {
      this.check();
      this.raf = this.media.paused || !this.data.loopEnabled ? 0 : requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  };
}
