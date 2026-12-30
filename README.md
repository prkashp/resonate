# Resonate

Browser extension for practising music with online audio and video: change pitch and speed, loop sections, and (later) split stems and detect chords. See [PLAN.md](PLAN.md) for the roadmap and [docs/analysis.md](docs/analysis.md) for the market analysis.

## Develop

```sh
npm install
npm run dev            # Chrome, with hot reload
npm run dev:firefox    # Firefox (Manifest V3)
npm test               # unit tests
npm run check          # type check
npm run lint
npm run build          # production build -> .output/chrome-mv3
npm run e2e            # real-browser tests (see below)
```

Load `.output/chrome-mv3` via `chrome://extensions` > Developer mode > Load unpacked.

## Browser tests

`npm run e2e` builds the extension, loads it into Chromium and drives a real YouTube video: speed, pitch, loops, markers, saved data, the waveform timeline, chord and key detection, and ad handling. `e2e/synthetic.mjs` plays a generated song with a known chord progression on a fake YouTube page and measures detection accuracy against the truth, so it needs no network. `e2e/harmony.mjs` runs on a real song (YouTube cuts off many videos in automated browsers after about 45 seconds, so only some tracks work; the default one does). It needs network access and a Chromium from Playwright (`npx playwright-core install chromium`, or set `CHROME_PATH`). Use `VIDEO=<url>` to test another video. It is kept out of `npm test` because it depends on YouTube, which sometimes serves ads and changes its page. The test waits out real ads.

## Layout

- `src/core/audio`: pitch/speed engine (SoundTouch AudioWorklet) and pure maths
- `src/core/harmony`: chord, key and note detection from the live audio (chroma, templates, YIN)
- `src/core/timeline`: the waveform strip drawn over the video
- `src/core/media`: finding the media element, DRM detection
- `src/core/messaging`: typed popup/background/content messages
- `src/entrypoints`: background, content script (YouTube), popup
- `tests`: unit tests (Vitest)
- `e2e`: real-browser tests (Playwright)

## Notes

- Pitch uses `@soundtouchjs/audio-worklet` (MPL-2.0). Speed alone uses the browser's native time-stretch; the Web Audio graph is only built once pitch is non-zero.
- Protected (EME) media is detected and left alone, since Web Audio would output silence.
