import type { SoundTouchNode } from '@soundtouchjs/audio-worklet';
import { clampCents, clampSemitones, clampSpeed, isNeutralPitch, pitchRatio } from './math';
import type { MediaTap, TapBlockedReason } from './tap';

/**
 * Applies speed and pitch to a media element.
 *
 * - Speed alone uses the browser's native time-stretching.
 * - The SoundTouch pitch shifter is added to the shared audio tap the first time pitch is
 *   non-zero, and stays in place (set to neutral) afterwards.
 */
export class PitchSpeedEngine {
  private node: SoundTouchNode | null = null;
  private attaching: Promise<void> | null = null;
  private failed = false;

  speed = 1;
  semitones = 0;
  cents = 0;

  constructor(
    private readonly media: HTMLMediaElement,
    private readonly tap: MediaTap,
    private readonly processorUrl: string,
  ) {}

  get blocked(): TapBlockedReason | undefined {
    return this.tap.blocked ?? (this.failed ? 'unsupported' : undefined);
  }

  async apply(next: { speed?: number; semitones?: number; cents?: number }): Promise<void> {
    if (next.speed !== undefined) this.speed = clampSpeed(next.speed);
    if (next.semitones !== undefined) this.semitones = clampSemitones(next.semitones);
    if (next.cents !== undefined) this.cents = clampCents(next.cents);

    if (!isNeutralPitch(this.semitones, this.cents) && !this.node && !this.blocked) {
      await this.attach();
    }

    if (this.node) {
      // Source runs at `speed` with browser pitch-correction off; SoundTouch undoes the
      // resulting pitch change and applies the requested shift.
      this.media.preservesPitch = false;
      this.media.playbackRate = this.speed;
      this.node.playbackRate.value = this.speed;
      this.node.pitch.value = pitchRatio(this.semitones, this.cents);
    } else {
      this.media.preservesPitch = true;
      this.media.playbackRate = this.speed;
    }
  }

  private attach(): Promise<void> {
    this.attaching ??= this.doAttach().catch((error) => {
      console.warn('[resonate] could not attach pitch engine', error);
      this.failed = true;
    });
    return this.attaching;
  }

  private async doAttach(): Promise<void> {
    const graph = await this.tap.ensure();
    if (!graph) return;
    // Loaded lazily: the package needs browser globals at import time, and pages that never
    // shift pitch should not pay for it.
    const { SoundTouchNode } = await import('@soundtouchjs/audio-worklet');
    await SoundTouchNode.register(graph.ctx, this.processorUrl);
    const node = new SoundTouchNode({ context: graph.ctx });
    graph.insert(node);
    this.node = node;
  }
}
