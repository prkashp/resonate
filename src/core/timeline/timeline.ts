import {
  fewerThreshold,
  chordModeLabel,
  nextChordMode,
  type ChordMode,
  type ChordTrack,
} from '../harmony/chord-track';
import { chordName } from '../harmony/chords';
import { formatReadout, type HarmonyReadout } from '../harmony/format';
import type { LoopController } from '../loop/loop-controller';
import { formatTime } from '../loop/loop';
import type { PeakStore } from '../waveform/peaks';
import { hitTest, timeToX, xToTime, type Hit } from './geometry';
import { layoutLens } from './lens';

export interface TimelineDeps {
  media: HTMLMediaElement;
  loops: LoopController;
  getStore: () => PeakStore | null;
  /** Message to show instead of a waveform (e.g. protected media), or null. */
  getNotice: () => string | null;
  /** Chord, key and note heard so far, or null when not available. */
  getHarmony: () => HarmonyReadout | null;
  /** Semitones the song is currently transposed by, so we can show both keys. */
  getShift: () => number;
  /** Which chord was heard when, so chord names can be drawn along the song. */
  getChordTrack: () => ChordTrack | null;
  getChordMode: () => ChordMode;
  /** Called when the user presses the chords button. */
  onChordModeChange: (mode: ChordMode) => void;
}

const HEIGHT = 88;
/** Room above the strip where the magnified chords pop up. */
const LENS = 56;
/** Height of the chord row along the top. */
const BAND = 22;
const BUTTON_W = 104;
const BUTTON_H = 18;
const DRAG_THRESHOLD_PX = 4;
const MEDIA_EVENTS = ['timeupdate', 'seeked', 'play', 'pause', 'durationchange', 'ratechange'];
const SWALLOWED_EVENTS = ['click', 'dblclick', 'mousedown', 'mouseup', 'contextmenu'];

type Drag =
  | { mode: 'select'; startX: number; moved: boolean }
  | { mode: 'edge'; which: 'loop-start' | 'loop-end' };

/** Waveform strip with playhead, loop region and markers. Click to seek, drag to loop. */
export class Timeline {
  private host: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private lens: HTMLCanvasElement | null = null;
  private observer: ResizeObserver | null = null;
  private raf = 0;
  private width = 0;
  private hoverX: number | null = null;
  private hoverY: number | null = null;
  private drag: Drag | null = null;
  private selection: { a: number; b: number } | null = null;

  constructor(private readonly deps: TimelineDeps) {}

  mount(parent: HTMLElement): void {
    if (this.host) return;
    const host = document.createElement('div');
    // The host lets clicks through; only the strip itself takes them.
    host.style.cssText = `position:absolute;left:12px;right:12px;bottom:64px;height:${LENS + HEIGHT}px;z-index:60;pointer-events:none;`;
    // Keep clicks from reaching the page, which would pause the video or toggle fullscreen.
    for (const type of SWALLOWED_EVENTS) host.addEventListener(type, (e) => e.stopPropagation());

    const shadow = host.attachShadow({ mode: 'open' });
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Song timeline. Click to jump, drag to loop a section.');
    canvas.style.cssText = `position:absolute;left:0;top:${LENS}px;width:100%;height:${HEIGHT}px;border-radius:6px;touch-action:none;pointer-events:auto;`;
    const lens = document.createElement('canvas');
    lens.setAttribute('aria-hidden', 'true');
    lens.style.cssText = `position:absolute;left:0;top:0;width:100%;height:${LENS}px;pointer-events:none;`;
    shadow.append(lens, canvas);
    parent.append(host);

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', this.onLeave);
    for (const type of MEDIA_EVENTS) this.deps.media.addEventListener(type, this.invalidate);

    this.observer = new ResizeObserver(this.invalidate);
    this.observer.observe(host);
    this.host = host;
    this.canvas = canvas;
    this.lens = lens;
    this.invalidate();
  }

  unmount(): void {
    for (const type of MEDIA_EVENTS) this.deps.media.removeEventListener(type, this.invalidate);
    this.observer?.disconnect();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.host?.remove();
    this.host = null;
    this.canvas = null;
    this.lens = null;
    this.observer = null;
  }

  /** Redraws on the next frame. Safe to call as often as you like. */
  readonly invalidate = (): void => {
    if (!this.host || this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
      // Keep the playhead moving while playing.
      if (!this.deps.media.paused) this.invalidate();
    });
  };

  // ---- pointer handling ---------------------------------------------------

  private xOf(e: PointerEvent): number {
    const rect = this.canvas?.getBoundingClientRect();
    return rect ? e.clientX - rect.left : 0;
  }

  private yOf(e: PointerEvent): number {
    const rect = this.canvas?.getBoundingClientRect();
    return rect ? e.clientY - rect.top : 0;
  }

  private overButton(x: number, y: number): boolean {
    const left = this.width - BUTTON_W - 6;
    return x >= left && x <= left + BUTTON_W && y >= 2 && y <= 2 + BUTTON_H;
  }

  private duration(): number {
    const d = this.deps.media.duration;
    return Number.isFinite(d) ? d : 0;
  }

  private hit(x: number): Hit {
    const { data } = this.deps.loops;
    return hitTest(x, this.width, this.duration(), data.loop, data.markers);
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (this.duration() === 0 || e.button !== 0) return;
    const x = this.xOf(e);
    if (this.overButton(x, this.yOf(e))) {
      this.deps.onChordModeChange(nextChordMode(this.deps.getChordMode()));
      this.invalidate();
      return;
    }
    this.canvas?.setPointerCapture(e.pointerId);
    const hit = this.hit(x);
    if (hit.kind === 'loop-start' || hit.kind === 'loop-end') {
      this.drag = { mode: 'edge', which: hit.kind };
    } else if (hit.kind === 'marker') {
      this.deps.loops.goToMarker(hit.id);
    } else {
      this.drag = { mode: 'select', startX: x, moved: false };
    }
    this.invalidate();
  };

  private readonly onMove = (e: PointerEvent): void => {
    const x = this.xOf(e);
    this.hoverX = x;
    this.hoverY = this.yOf(e);
    const duration = this.duration();
    const { drag } = this;
    if (drag?.mode === 'select') {
      if (!drag.moved && Math.abs(x - drag.startX) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      this.selection = {
        a: xToTime(drag.startX, duration, this.width),
        b: xToTime(x, duration, this.width),
      };
    } else if (drag?.mode === 'edge') {
      const loop = this.deps.loops.data.loop;
      if (loop) {
        const t = xToTime(x, duration, this.width);
        if (drag.which === 'loop-start') this.deps.loops.setLoop(t, loop.end);
        else this.deps.loops.setLoop(loop.start, t);
      }
    } else if (this.canvas) {
      const hit = this.hit(x);
      this.canvas.style.cursor = this.overButton(x, this.yOf(e))
        ? 'pointer'
        : hit.kind === 'loop-start' || hit.kind === 'loop-end'
          ? 'ew-resize'
          : hit.kind === 'marker'
            ? 'pointer'
            : 'crosshair';
    }
    this.invalidate();
  };

  private readonly onUp = (e: PointerEvent): void => {
    const { drag } = this;
    this.drag = null;
    if (drag?.mode === 'select') {
      if (drag.moved && this.selection) this.deps.loops.setLoop(this.selection.a, this.selection.b);
      else this.deps.loops.seek(xToTime(this.xOf(e), this.duration(), this.width));
    }
    this.selection = null;
    this.invalidate();
  };

  private readonly onLeave = (): void => {
    this.hoverX = null;
    this.hoverY = null;
    this.invalidate();
  };

  // ---- drawing ------------------------------------------------------------

  private draw(): void {
    const canvas = this.canvas;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(canvas.clientWidth));
    this.width = width;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(HEIGHT * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(HEIGHT * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, HEIGHT);

    // The row above the strip, cleared every frame.
    const lensCtx = this.lens?.getContext('2d') ?? null;
    if (this.lens && lensCtx) {
      if (
        this.lens.width !== Math.floor(width * dpr) ||
        this.lens.height !== Math.floor(LENS * dpr)
      ) {
        this.lens.width = Math.floor(width * dpr);
        this.lens.height = Math.floor(LENS * dpr);
      }
      lensCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lensCtx.clearRect(0, 0, width, LENS);
    }

    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, width, HEIGHT);

    const notice = this.deps.getNotice();
    const duration = this.duration();
    if (notice || duration === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(notice ?? 'Timeline is not available for this video.', 12, HEIGHT / 2);
      return;
    }

    const { data } = this.deps.loops;
    const waveTop = BAND;
    const waveHeight = HEIGHT - BAND;
    const mid = waveTop + waveHeight / 2;
    const px = timeToX(this.deps.media.currentTime, duration, width);

    // Loop region, drawn behind everything else.
    const sel = this.selection;
    const region = sel
      ? { start: Math.min(sel.a, sel.b), end: Math.max(sel.a, sel.b), on: true }
      : data.loop
        ? { ...data.loop, on: data.loopEnabled }
        : null;
    if (region) {
      const x0 = timeToX(region.start, duration, width);
      const x1 = timeToX(region.end, duration, width);
      ctx.fillStyle = region.on ? 'rgba(66,153,255,0.35)' : 'rgba(180,180,180,0.25)';
      ctx.fillRect(x0, 0, Math.max(1, x1 - x0), HEIGHT);
      ctx.fillStyle = region.on ? '#4299ff' : '#aaa';
      ctx.fillRect(x0 - 1, 0, 2, HEIGHT);
      ctx.fillRect(x1 - 1, 0, 2, HEIGHT);
    }

    // Waveform. What has already played is bright, what is still ahead is dimmer, and parts
    // not heard yet are a faint dotted line.
    const store = this.deps.getStore();
    const cols = store ? store.columns(width, duration) : new Float32Array(width).fill(-1);
    for (let x = 0; x < width; x++) {
      const v = cols[x] ?? -1;
      if (v < 0) {
        if (x % 3 === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.25)';
          ctx.fillRect(x, mid, 1, 1);
        }
        continue;
      }
      const h = Math.max(1, Math.sqrt(v) * (waveHeight - 10));
      ctx.fillStyle = x < px ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.4)';
      ctx.fillRect(x, mid - h / 2, 1, h);
    }

    this.drawChordBand(ctx, width, duration);
    if (lensCtx) this.drawLens(lensCtx, width);
    this.drawReadout(ctx, width);

    // Markers: a line down the strip, with its flag just under the chord row.
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    data.markers.forEach((m, i) => {
      const x = Math.round(timeToX(m.time, duration, width));
      ctx.fillStyle = '#ffb300';
      ctx.fillRect(x, 0, 1, HEIGHT);
      const label = m.label || String(i + 1);
      const w = Math.min(70, ctx.measureText(label).width + 8);
      ctx.fillRect(x, BAND + 1, w, 15);
      ctx.fillStyle = '#000';
      ctx.fillText(label.length > 10 ? `${label.slice(0, 9)}…` : label, x + 4, BAND + 3);
    });

    // Pending A point.
    if (data.loop === null && this.deps.loops.pendingStart !== null) {
      const x = timeToX(this.deps.loops.pendingStart, duration, width);
      ctx.fillStyle = '#4299ff';
      ctx.fillRect(x - 1, 0, 2, HEIGHT);
      ctx.fillText('A', x + 4, HEIGHT - 15);
    }

    // Hover time.
    // Not over the chord row, where the button lives.
    if (this.hoverX !== null && !this.drag && (this.hoverY ?? 0) >= BAND) {
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillRect(Math.round(this.hoverX), 0, 1, HEIGHT);
      ctx.fillStyle = '#fff';
      const label = formatTime(xToTime(this.hoverX, duration, width));
      const lx = Math.min(this.hoverX + 6, width - ctx.measureText(label).width - 4);
      ctx.fillText(label, Math.max(2, lx), HEIGHT - 15);
    }

    // Playhead.
    ctx.fillStyle = '#ff3b30';
    ctx.fillRect(px - 1, 0, 2, HEIGHT);

    this.drawChordButton(ctx, width);
  }

  /** Chord names along the top, where in the song they happen. The current one is highlighted. */
  private drawChordBand(ctx: CanvasRenderingContext2D, width: number, duration: number): void {
    const mode = this.deps.getChordMode();
    const track = this.deps.getChordTrack();
    if (mode === 'off' || !track) return;

    const now = this.deps.media.currentTime;
    // Names must not run under the button.
    const labelLimit = width - BUTTON_W - 12;
    let labelEnd = -Infinity;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const segments =
      mode === 'fewer' ? track.dominant(fewerThreshold(width / duration)) : track.segments();
    for (const seg of segments) {
      const x0 = timeToX(seg.start, duration, width);
      const w = timeToX(seg.end, duration, width) - x0;
      if (w < 1) continue;
      const current = now >= seg.start && now < seg.end;
      ctx.fillStyle = current
        ? 'rgba(255,179,0,0.9)'
        : seg.chord.minor
          ? 'rgba(170,120,255,0.55)'
          : 'rgba(66,153,255,0.55)';
      ctx.fillRect(x0 + 0.5, 2, Math.max(1, w - 1), BAND - 4);

      // Where chords are packed tightly, a name is only drawn if there is room for it after
      // the last name, so the ones that are shown stay readable.
      // In "all" mode the names pop up above the strip instead (see drawLens).
      if (mode !== 'fewer') continue;
      const label = chordName(seg.chord);
      const textWidth = ctx.measureText(label).width;
      const left = x0 + 3;
      if (left >= labelEnd + 4 && left + textWidth <= labelLimit) {
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.strokeText(label, left, BAND / 2 + 0.5); // outline so it reads over any colour
        ctx.fillText(label, left, BAND / 2 + 0.5);
        labelEnd = left + textWidth;
      }
    }
  }

  /**
   * "All chords" mode: names pop up above the strip like icons in the macOS Dock. The chord
   * playing now is the biggest, the ones either side shrink away, and the sizes slide along
   * with the song.
   */
  private drawLens(ctx: CanvasRenderingContext2D, width: number): void {
    if (this.deps.getChordMode() !== 'all') return;
    const track = this.deps.getChordTrack();
    const duration = this.duration();
    if (!track || duration === 0) return;
    // Brief flickers are left out here: they would make the row twitch.
    const segments = track.segments(1);
    if (segments.length === 0) return;

    const BASE_FONT = 11;
    const font = (scale: number): string => `bold ${BASE_FONT * scale}px system-ui, sans-serif`;
    const now = this.deps.media.currentTime;
    const pills = layoutLens(segments, now, (label, scale) => {
      ctx.font = font(scale);
      return ctx.measureText(label).width;
    });

    // Keep the whole row on screen when the playhead is near an edge.
    const anchor = timeToX(now, duration, width);
    let shift = 0;
    const left = Math.min(...pills.map((p) => anchor + p.center - p.width / 2));
    const right = Math.max(...pills.map((p) => anchor + p.center + p.width / 2));
    if (left < 4) shift = 4 - left;
    else if (right > width - 4) shift = width - 4 - right;

    // Far ones first so the nearest are drawn on top.
    const nearest = pills.reduce((a, b) => (b.scale > a.scale ? b : a));
    for (const pill of [...pills].sort((a, b) => a.scale - b.scale)) {
      const size = BASE_FONT * pill.scale;
      const h = size * 1.5;
      const x = anchor + shift + pill.center - pill.width / 2;
      const y = LENS - 4 - h; // sits on the strip and grows upward
      const isNow = pill === nearest;

      ctx.save();
      ctx.globalAlpha = 0.5 + 0.5 * pill.nearness;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = isNow ? 10 : 4;
      ctx.fillStyle = isNow
        ? 'rgba(255,179,0,0.95)'
        : pill.chord.minor
          ? 'rgba(150,100,235,0.92)'
          : 'rgba(50,130,240,0.92)';
      ctx.beginPath();
      ctx.roundRect(x, y, pill.width, h, Math.min(10, h / 3));
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = 0.6 + 0.4 * pill.nearness;
      ctx.font = font(pill.scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isNow ? '#000' : '#fff';
      ctx.fillText(chordName(pill.chord), x + pill.width / 2, y + h / 2 + size * 0.05);
      ctx.restore();
    }
  }

  /** The button that cycles all chords, fewer chords, off. */
  private drawChordButton(ctx: CanvasRenderingContext2D, width: number): void {
    const x = width - BUTTON_W - 6;
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.beginPath();
    ctx.roundRect(x, 2, BUTTON_W, BUTTON_H, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(
      chordModeLabel(this.deps.getChordMode()),
      x + BUTTON_W / 2,
      2 + BUTTON_H / 2 + 0.5,
    );
    ctx.textAlign = 'left';
  }

  /** The chord right now, plus key and note, in the bottom-right corner. */
  private drawReadout(ctx: CanvasRenderingContext2D, width: number): void {
    const harmony = this.deps.getHarmony();
    if (!harmony) return;
    const text = formatReadout(harmony, this.deps.getShift());
    const detail = text.note ? `Key ${text.key}  ·  Note ${text.note}` : `Key ${text.key}`;

    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 19px system-ui, sans-serif';
    const chordWidth = ctx.measureText(text.chord).width;
    ctx.font = '11px system-ui, sans-serif';
    const detailWidth = ctx.measureText(detail).width;

    const boxWidth = Math.max(chordWidth, detailWidth) + 16;
    const x = width - boxWidth - 6;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.roundRect(x, HEIGHT - 48, boxWidth, 42, 6);
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(text.chord, x + boxWidth - 8, HEIGHT - 26);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(detail, x + boxWidth - 8, HEIGHT - 12);
    ctx.textAlign = 'left';
  }
}
