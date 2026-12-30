export type TapBlockedReason = 'drm' | 'unsupported';

export interface TapGraph {
  ctx: AudioContext;
  /** Reads what is playing, without altering it. */
  analyser: AnalyserNode;
  /** Routes the sound through `node` (e.g. the pitch shifter) on its way to the speakers. */
  insert(node: AudioNode): void;
}

/**
 * Routes a media element's sound through Web Audio so it can be analysed and processed.
 *
 * `createMediaElementSource` can only be called once per element and cannot be undone, so
 * this is built lazily, the first time a feature needs it, and then shared:
 *
 *   element -> analyser            (waveform recording)
 *   element -> pass-through gain -> speakers   (or -> effect -> speakers once inserted)
 */
export class MediaTap {
  blocked: TapBlockedReason | undefined;
  graph: TapGraph | null = null;
  private pending: Promise<TapGraph | null> | null = null;

  constructor(
    private readonly media: HTMLMediaElement,
    private readonly isProtected: (el: HTMLMediaElement) => boolean,
  ) {}

  ensure(): Promise<TapGraph | null> {
    this.pending ??= this.build().catch((error) => {
      console.warn('[resonate] could not tap audio', error);
      this.blocked = 'unsupported';
      return null;
    });
    return this.pending;
  }

  private async build(): Promise<TapGraph | null> {
    // Protected media would come out silent through Web Audio, so leave it alone.
    if (this.isProtected(this.media)) {
      this.blocked = 'drm';
      return null;
    }
    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(this.media);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const pass = ctx.createGain();
    source.connect(analyser);
    source.connect(pass);
    pass.connect(ctx.destination);

    // A suspended context would make the video silent, so keep it running.
    const resume = (): void => {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    };
    this.media.addEventListener('play', resume);
    resume();

    this.graph = {
      ctx,
      analyser,
      insert(node) {
        pass.disconnect();
        pass.connect(node);
        node.connect(ctx.destination);
      },
    };
    return this.graph;
  }
}
