import type { LoopController } from '../loop/loop-controller';
import { formatTime } from '../loop/loop';
import type { PeakStore } from '../waveform/peaks';
import { hitTest, timeToX, xToTime, type Hit } from './geometry';

export interface TimelineDeps {
  media: HTMLMediaElement;
  loops: LoopController;
  getStore: () => PeakStore | null;
  /** Message to show instead of a waveform (e.g. protected media), or null. */
  getNotice: () => string | null;
}

const HEIGHT = 64;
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
  private observer: ResizeObserver | null = null;
  private raf = 0;
  private width = 0;
  private hoverX: number | null = null;
  private drag: Drag | null = null;
  private selection: { a: number; b: number } | null = null;

  constructor(private readonly deps: TimelineDeps) {}

  mount(parent: HTMLElement): void {
    if (this.host) return;
    const host = document.createElement('div');
    host.style.cssText = `position:absolute;left:12px;right:12px;bottom:64px;height:${HEIGHT}px;z-index:60;`;
    // Keep clicks from reaching the page, which would pause the video or toggle fullscreen.
    for (const type of SWALLOWED_EVENTS) host.addEventListener(type, (e) => e.stopPropagation());

    const shadow = host.attachShadow({ mode: 'open' });
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Song timeline. Click to jump, drag to loop a section.');
    canvas.style.cssText = `display:block;width:100%;height:${HEIGHT}px;border-radius:6px;touch-action:none;`;
    shadow.append(canvas);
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
      this.canvas.style.cursor =
        hit.kind === 'loop-start' || hit.kind === 'loop-end'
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
    const mid = HEIGHT / 2;

    // Loop region, drawn behind the waveform.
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

    // Waveform. Parts not heard yet are a faint dotted line.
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
      const h = Math.max(1, Math.sqrt(v) * (HEIGHT - 10));
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(x, mid - h / 2, 1, h);
    }

    // Markers.
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    data.markers.forEach((m, i) => {
      const x = Math.round(timeToX(m.time, duration, width));
      ctx.fillStyle = '#ffb300';
      ctx.fillRect(x, 0, 1, HEIGHT);
      const label = m.label || String(i + 1);
      const w = Math.min(70, ctx.measureText(label).width + 8);
      ctx.fillRect(x, 0, w, 15);
      ctx.fillStyle = '#000';
      ctx.fillText(label.length > 10 ? `${label.slice(0, 9)}…` : label, x + 4, 2);
    });

    // Pending A point.
    if (data.loop === null && this.deps.loops.pendingStart !== null) {
      const x = timeToX(this.deps.loops.pendingStart, duration, width);
      ctx.fillStyle = '#4299ff';
      ctx.fillRect(x - 1, 0, 2, HEIGHT);
      ctx.fillText('A', x + 4, HEIGHT - 15);
    }

    // Hover time.
    if (this.hoverX !== null && !this.drag) {
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillRect(Math.round(this.hoverX), 0, 1, HEIGHT);
      ctx.fillStyle = '#fff';
      const label = formatTime(xToTime(this.hoverX, duration, width));
      const lx = Math.min(this.hoverX + 6, width - ctx.measureText(label).width - 4);
      ctx.fillText(label, Math.max(2, lx), HEIGHT - 15);
    }

    // Playhead.
    const px = timeToX(this.deps.media.currentTime, duration, width);
    ctx.fillStyle = '#ff3b30';
    ctx.fillRect(px - 1, 0, 2, HEIGHT);
  }
}
