import { PitchSpeedEngine } from '@/core/audio/engine';
import { MediaTap } from '@/core/audio/tap';
import { formatReadout } from '@/core/harmony/format';
import { HarmonySession } from '@/core/harmony/session';
import { LoopController } from '@/core/loop/loop-controller';
import { findPrimaryMedia, isProtectedMedia } from '@/core/media/find-media';
import type { Message, PlayerState, PracticeState, Reply } from '@/core/messaging/messages';
import { emptySongData, songKeyFromUrl } from '@/core/storage/song-data';
import {
  loadChordMode,
  loadTimelineVisible,
  saveChordMode,
  saveTimelineVisible,
} from '@/core/storage/settings';
import type { ChordMode } from '@/core/harmony/chord-track';
import { loadHarmony, saveHarmony } from '@/core/storage/harmony';
import { loadSong, saveSong } from '@/core/storage/songs';
import { loadPeaks, savePeaks } from '@/core/storage/waveform';
import { Timeline } from '@/core/timeline/timeline';
import { WaveformSession } from '@/core/waveform/session';

const SAVE_DELAY_MS = 400;

/** Everything attached to one media element. */
interface Session {
  media: HTMLMediaElement;
  tap: MediaTap;
  engine: PitchSpeedEngine;
  loops: LoopController;
  waveform: WaveformSession;
  harmony: HarmonySession;
  /** Present only while the timeline is shown. */
  timeline: Timeline | null;
  /** Song whose data is currently in `loops`. */
  key: string | null;
  /** False while a song's saved data is still being read, so we never overwrite it with empty data. */
  loaded: boolean;
  saveTimer: ReturnType<typeof setTimeout> | undefined;
}

export default defineContentScript({
  matches: ['*://*.youtube.com/*'],
  runAt: 'document_idle',
  main() {
    const sessions = new WeakMap<HTMLMediaElement, Session>();
    const processorUrl = browser.runtime.getURL('/soundtouch-processor.js');
    let timelineVisible = false;
    let chordMode: ChordMode = 'all';

    function flush(s: Session): void {
      clearTimeout(s.saveTimer);
      s.saveTimer = undefined;
      if (s.key && s.loaded) void saveSong(s.key, s.loops.data);
    }

    function scheduleSave(s: Session): void {
      if (!s.loaded) return;
      clearTimeout(s.saveTimer);
      s.saveTimer = setTimeout(() => flush(s), SAVE_DELAY_MS);
    }

    const playerContainer = (): HTMLElement =>
      document.querySelector<HTMLElement>('#movie_player') ?? document.body;

    /** While an ad plays, the element carries the ad, not the song, under the song's address. */
    const songIsPlaying = (): boolean => !playerContainer().classList.contains('ad-showing');

    /** Shows or hides the timeline (and the audio tap that feeds it) to match the setting. */
    function applyTimeline(s: Session): void {
      if (timelineVisible) {
        if (!s.timeline) {
          s.timeline = new Timeline({
            media: s.media,
            loops: s.loops,
            getStore: () => s.waveform.store,
            getHarmony: () => s.harmony.readout,
            getShift: () => s.engine.semitones,
            getChordTrack: () => s.harmony.track,
            getChordMode: () => chordMode,
            onChordModeChange: (mode) => {
              chordMode = mode;
              void saveChordMode(mode);
              s.timeline?.invalidate();
            },
            getNotice: () =>
              !songIsPlaying()
                ? 'Ad playing. The timeline returns with the song.'
                : s.tap.blocked === 'drm'
                  ? 'Waveform is unavailable for protected media.'
                  : s.tap.blocked
                    ? 'Waveform could not start on this page.'
                    : null,
          });
          s.timeline.mount(playerContainer());
        }
        void s.waveform.start().then(() => s.timeline?.invalidate());
        void s.harmony.start();
      } else {
        s.timeline?.unmount();
        s.timeline = null;
        s.waveform.stop();
        s.harmony.stop();
      }
    }

    function createSession(media: HTMLMediaElement): Session {
      const tap = new MediaTap(media, isProtectedMedia);
      const s: Session = {
        media,
        tap,
        engine: new PitchSpeedEngine(media, tap, processorUrl),
        loops: new LoopController(
          media,
          () => {
            scheduleSave(s);
            s.timeline?.invalidate();
          },
          () => crypto.randomUUID(),
          songIsPlaying,
        ),
        waveform: new WaveformSession(
          media,
          tap,
          { load: loadPeaks, save: savePeaks },
          () => s.timeline?.invalidate(),
          songIsPlaying,
        ),
        harmony: new HarmonySession(
          media,
          tap,
          { load: loadHarmony, save: saveHarmony },
          () => s.timeline?.invalidate(),
          songIsPlaying,
        ),
        timeline: null,
        key: null,
        loaded: false,
        saveTimer: undefined,
      };
      s.loops.attach();
      if (timelineVisible) applyTimeline(s);
      return s;
    }

    async function switchSong(s: Session, key: string | null): Promise<void> {
      flush(s);
      s.key = key;
      s.waveform.setSong(key);
      s.harmony.setSong(key);
      s.loaded = false;
      s.loops.load(emptySongData());
      if (!key) {
        s.loaded = true;
        return;
      }
      const data = await loadSong(key);
      if (s.key === key) {
        s.loops.load(data);
        s.loaded = true;
      }
    }

    /** Finds the current media element and makes sure its session matches the current song. */
    async function sync(): Promise<Session | null> {
      const media = findPrimaryMedia();
      if (!media) return null;
      let s = sessions.get(media);
      if (!s) {
        s = createSession(media);
        sessions.set(media, s);
      }
      const key = songKeyFromUrl(location.href);
      if (key !== s.key || (key === null && !s.loaded)) await switchSong(s, key);
      return s;
    }

    function practiceOf(s: Session): PracticeState {
      const { data, pendingStart } = s.loops;
      return {
        songKey: s.key,
        time: s.media.currentTime,
        duration: Number.isFinite(s.media.duration) ? s.media.duration : 0,
        loop: data.loop,
        loopEnabled: data.loopEnabled,
        pendingStart,
        markers: data.markers,
        harmony: formatReadout(s.harmony.readout, s.engine.semitones),
      };
    }

    const stateOf = (s: Session | null): PlayerState =>
      s
        ? {
            available: true,
            pitchBlockedReason: s.engine.blocked,
            speed: s.engine.speed,
            semitones: s.engine.semitones,
            cents: s.engine.cents,
            practice: practiceOf(s),
            timelineVisible,
          }
        : {
            available: false,
            speed: 1,
            semitones: 0,
            cents: 0,
            practice: null,
            timelineVisible,
          };

    async function handle(msg: Message): Promise<Reply> {
      await ready;
      const s = await sync();
      if (!s) return { ok: true, state: stateOf(null) };
      const { engine, loops } = s;
      switch (msg.type) {
        case 'get-state':
          break;
        case 'set-speed':
          await engine.apply({ speed: msg.speed });
          break;
        case 'set-pitch':
          await engine.apply({ semitones: msg.semitones, cents: msg.cents ?? engine.cents });
          break;
        case 'nudge':
          if (msg.target === 'speed') {
            await engine.apply({ speed: engine.speed + msg.direction * 0.05 });
          } else {
            await engine.apply({ semitones: engine.semitones + msg.direction });
          }
          break;
        case 'loop-ab':
          loops.cycleAB();
          break;
        case 'loop-toggle':
          loops.toggleEnabled();
          break;
        case 'loop-clear':
          loops.clearLoop();
          break;
        case 'marker-add':
          loops.addMarkerHere();
          break;
        case 'marker-remove':
          loops.removeMarker(msg.id);
          break;
        case 'marker-rename':
          loops.renameMarker(msg.id, msg.label);
          break;
        case 'marker-go':
          loops.goToMarker(msg.id);
          break;
        case 'marker-loop':
          loops.loopSection(msg.id);
          break;
        case 'go-previous':
          loops.previous();
          break;
        case 'go-next':
          loops.next();
          break;
        case 'timeline-toggle':
          timelineVisible = !timelineVisible;
          void saveTimelineVisible(timelineVisible);
          applyTimeline(s);
          break;
      }
      return { ok: true, state: stateOf(s) };
    }

    browser.runtime.onMessage.addListener((msg: Message) =>
      handle(msg).catch((e): Reply => ({ ok: false, error: String(e) })),
    );

    // YouTube is a single-page app: switch songs without a page load.
    document.addEventListener('yt-navigate-finish', () => void sync());
    addEventListener('pagehide', () => {
      const media = findPrimaryMedia();
      const s = media && sessions.get(media);
      if (s) {
        flush(s);
        s.waveform.flush();
        s.harmony.flush();
      }
    });

    // Read the saved setting before the first sync so the timeline appears straight away.
    const ready = Promise.all([loadTimelineVisible(), loadChordMode()])
      .then(([visible, mode]) => {
        timelineVisible = visible;
        chordMode = mode;
      })
      .catch(() => undefined);
    void ready.then(sync);
  },
});
