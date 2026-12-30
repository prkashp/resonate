# Resonate: Plan

A browser extension for musicians to practice with online audio and video: change pitch and speed, loop sections, split stems, and detect chords. It is inspired by "Transpose: pitch ▸ speed ▸ loop" (Transpose Studio B.V.). We build it clean-room: we observe behavior, permissions and architecture, then write our own code, models, assets and branding.

## Decisions (2026-12-30)

- **Targets:** Chrome Web Store first, then Firefox.
- **Monetization:** tiers (free core, paid compute-heavy Studio features).
- **Sites:** YouTube first. Spotify and other DRM sites are out of v1 (see "DRM risk").
- **Pitch engine:** SoundTouch (`@soundtouchjs/audio-worklet`, MPL-2.0) to avoid Rubber Band's GPL. Revisit if audio quality is not good enough.
- **Stack:** TypeScript, WXT (Manifest V3 for Chrome, same codebase builds for Firefox), Svelte, Web Audio `AudioWorklet` + WASM DSP, `onnxruntime-web` for models, IndexedDB for storage. Chosen because WXT gives cross-browser builds, HMR and manifest generation, and Svelte keeps the injected UI small.

## DRM risk

Sites like Spotify, Netflix and paid YouTube rentals use Encrypted Media Extensions (Widevine). The browser decrypts audio inside a protected pipeline. Consequences:

- Speed change through the element's `playbackRate` still works.
- Pitch shifting needs the samples in Web Audio, and Chrome gives silence for protected media. Pitch would break or mute the song.
- Stem separation and chord detection need the raw waveform. Getting it from protected content (for example by capturing it) raises copyright and terms-of-service problems and may violate the store's policy.

Regular YouTube videos are not DRM-protected, so they are the safe first target. We revisit other sites only after a legal and technical review.

## What the target does

Version 6.5.8, about 1M users, 4.0 rating, closed source.

- **Core (free):** pitch shift with fine-tune, speed 25–400% without changing pitch, A-B loops, markers and sections.
- **Studio (paid after 3 songs):** AI stems (vocals, drums, bass, guitar, piano, other), chord/key/tempo detection on a waveform, beat-snapped clips, practice sequences, count-in, a practice ramp (stepwise tempo/key increases).
- **Extras:** formant control, EQ, a player for local files, saved settings, playlists, sync, share links.

Complaints to design against: the 6.x UI is complicated, audio glitches when pitching up, speed resets after Spotify skips, and YouTube stutters while the extension runs in the background.

## Phase 0: Analysis (about 3–4 days)

Output: `docs/analysis.md`.

1. Read the manifest: permissions, host permissions, content-script matches, offscreen document, side panel, service worker.
2. Work out how it gets audio on YouTube and how it handles DRM sites.
3. Work out how stems and chords are produced, and whether anything leaves the machine.
4. Map the UX in every state, including "Compact" mode.
5. Read the privacy policy and store disclosures.
6. Mine reviews into requirements.

Clean-room rule: manifest and observed behavior only. We do not read or copy their minified source.

## Phase 1: MVP (about 3–4 weeks)

1. Scaffold WXT + Svelte + TS, linting, tests, CI.
2. Media hooking on YouTube, including SPA navigation.
3. Speed and pitch (semitones and cents), bypass mode, glitch tests across ±12 semitones at 50–200%.
4. A-B loops, named sections, keyboard shortcuts, waveform.
5. Per-song persistence in IndexedDB.
6. Local-file player.
7. Options page, privacy policy, store build.

Exit criteria: no audible glitches in the range above, under 3% extra CPU when idle, and zero effect on pages where it is off.

## Phase 2: Studio (about 4–6 weeks)

- Chord, key and tempo detection. **Lightweight version done** (listens as the song plays; chords drawn along the timeline strip with an all / fewer / off button; in "all" mode names pop up above the strip Dock-style, biggest for the current chord, plus current chord, key and note; see `src/core/harmony`). Still to do: a proper model for better chord accuracy (sevenths, inversions), tempo/beat detection, analysing the whole song up front instead of only what has been heard, key-aware note spelling (D♭ not C♯ in flat keys).
- Stem separation with an open-licensed model (Demucs family, license-checked) on WebGPU with a WASM fallback, run in an offscreen document or worker, cached in IndexedDB.
- Stem mixer (volume, mute, solo), count-in, practice sequences, practice ramp, formant control, EQ.
- Tiers: free core with unlimited songs, paid for stems and chords beyond a quota.

## Phase 3: Improvements

1. Simple mode by default: one slim bar, Studio one click away.
2. Reliability: speed state survives site navigation, plus an audio self-test.
3. Idle means idle: nothing runs in background tabs, WASM and models load lazily.
4. Auto-detected song sections as markers.
5. Practice analytics: time per song, tempo progress, streaks.
6. Export of stems and loops for personal practice.
7. Chord chart with a capo/transposition helper.
8. Metronome aligned to detected beats.
9. Account-free sync: file export/import first, optional encrypted sync later.
10. Firefox build: no offscreen documents or `tabCapture`, so audio work moves to content scripts and workers.

## Frontend design step (later)

Collected UI notes to handle together in a design pass, not one by one:

- **Sliders should rest in the middle.** Speed currently runs 25-200% linearly, so 100% sits near the left while pitch 0 sits in the middle. Fix: run speed over 25-400% on a log scale, which puts 100% exactly in the centre and matches the product's range. Consider a "reset to 100% / 0" control and snapping near the centre.
- Popup is plain; needs a real visual design, spacing and dark/light handling.
- Keyboard-shortcut rebinding UI (Chrome only allows setting them on `chrome://extensions/shortcuts`).

## Risks

| Risk                                           | Handling                                                  |
| ---------------------------------------------- | --------------------------------------------------------- |
| DRM sites output silence or raise legal issues | YouTube first, legal review before others                 |
| Store policy and review                        | Minimal permissions, clear privacy policy, no remote code |
| Model and WASM size                            | Lazy download, size budget                                |
| IP and trademark                               | Clean-room, own name and branding                         |
| Site changes break hooks                       | Per-site adapters, test matrix                            |
| Firefox API gaps                               | Keep audio logic behind an adapter layer from day one     |
