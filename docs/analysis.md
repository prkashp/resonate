# Phase 0 Analysis: Transpose 6.5.8

Sources: Chrome Web Store listing and reviews, the published manifest, and the package file listing (names and sizes only). We did not read their source code (clean-room).

## Manifest facts

- Manifest V3, minimum Chrome 127, ES-module service worker.
- **Required permissions:** `activeTab`, `contextMenus`, `offscreen`, `scripting`, `storage`, `sidePanel`.
- **Optional permissions:** `tabCapture`, and host access to `*://*/*`. They ask at runtime instead of up front, which is a trust and store-review win. We should copy this approach.
- **UI surfaces:** toolbar popup, side panel, and a content-script player. The store build is about 10 MB packed, 43 MB unpacked.
- **Shortcuts:** about 35 `commands` (play/pause, seek, speed, transpose, pitch, formant, volume, vocal reducer, EQ, loop, A-B loop, add marker, jump to markers 1-9). Chrome allows only 4 suggested default keys, so most are user-assigned.
- **CSP:** `wasm-unsafe-eval` for WASM, no remote code.
- **`externally_connectable`:** the vendor website can message the extension (account and licence flow, presumably).
- **Web-accessible resources:** a WASM binary, three AudioWorklet processors (names suggest pitch/time-stretch, a second stretcher, and stem capture) and i18n files, exposed to all sites.
- **Localization:** about 54 locales.

## What the package contents imply

Inferred from file names and sizes, not from reading code:

| Concern                | Likely approach                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| Pitch and time-stretch | A Rubber Band WASM build (`rb.wasm`, about 380 KB) driven from AudioWorklets               |
| ML inference           | `onnxruntime-web` with the WebGPU (JSEP) build, about 29 MB of WASM, so models run locally |
| Beat tracking          | A "beat-this"-style model with a mel filterbank                                            |
| Analysis               | A separate analysis module (key, chords, tempo)                                            |
| Stems                  | An "stem capture" worklet, so stems appear to be built from live capture plus model output |
| Heavy work             | An `offscreen` document, which is how MV3 hosts long-running audio and WebGPU              |

## Answers to the Phase 0 questions

1. **Permissions:** known, and conservative (see above).
2. **How audio is obtained:** not fully answerable from the manifest. Optional `tabCapture` suggests tab capture for some sites, and the content-script player suggests direct media-element hooking for others. To confirm by observing behavior: on YouTube, check whether pitch works with no capture permission granted.
3. **Local vs. uploaded:** the bundled ONNX runtime and models support the "processed in your browser" claim. A network trace while using stems on a test video would confirm it.
4. **UX:** still to capture (popup, side panel, compact mode, in-page player).

## Implications for Resonate

- **Use optional permissions.** `activeTab` plus runtime-requested hosts and `tabCapture`.
- **Plan a small first download.** The package size means model weights should download lazily, not ship in the extension.
- **Firefox gaps.** There is no `offscreen`, `tabCapture` or `sidePanel` in Firefox. Use `sidebar_action`, and run audio and inference in content scripts and workers. Put an adapter layer between the audio core and the browser APIs from the start.
- **Rubber Band license.** It is GPL, with a commercial license available. A paid tier needs either that license or a different engine (SoundTouch is LGPL). **Decided: start with SoundTouch** (MPL-2.0 worklet package). Revisit if quality falls short.
- **Keyboard shortcuts** are a core part of the product, so budget time for a rebinding UI inside the extension.

## Still open

- Capture a hands-on UX walkthrough (needs a manual session in Chrome).
- Confirm the YouTube audio path and the network behavior with DevTools.
- Check licensing for candidate stem and beat models (Demucs, beat-this).
- Legal read on DRM sites before any support.
