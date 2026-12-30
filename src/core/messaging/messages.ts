import type { ReadoutText } from '../harmony/format';
import type { Loop, Marker } from '../loop/loop';

export interface PracticeState {
  /** Identifies the song; null on pages where we cannot save anything. */
  songKey: string | null;
  time: number;
  duration: number;
  loop: Loop | null;
  loopEnabled: boolean;
  /** Start point waiting for the second A-B press. */
  pendingStart: number | null;
  markers: Marker[];
  /** Chord, key and note as shown on the timeline (including any transposition). */
  harmony: ReadoutText;
}

export interface PlayerState {
  /** A usable media element was found on the page. */
  available: boolean;
  /** Why pitch shifting is unavailable (e.g. protected media), if it is. */
  pitchBlockedReason?: 'drm' | 'unsupported';
  speed: number;
  semitones: number;
  cents: number;
  practice: PracticeState | null;
  timelineVisible: boolean;
}

export type Message =
  | { type: 'get-state' }
  | { type: 'set-speed'; speed: number }
  | { type: 'set-pitch'; semitones: number; cents?: number }
  | { type: 'nudge'; target: 'speed' | 'pitch'; direction: 1 | -1 }
  | { type: 'loop-ab' }
  | { type: 'loop-toggle' }
  | { type: 'loop-clear' }
  | { type: 'marker-add' }
  | { type: 'marker-remove'; id: string }
  | { type: 'marker-rename'; id: string; label: string }
  | { type: 'marker-go'; id: string }
  | { type: 'marker-loop'; id: string }
  | { type: 'go-previous' }
  | { type: 'go-next' }
  | { type: 'timeline-toggle' };

export type Reply = { ok: true; state: PlayerState } | { ok: false; error: string };
