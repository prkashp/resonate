// Feature test: speed, pitch, loops, markers, persistence and the waveform timeline,
// on a real YouTube video. Run with `npm run e2e` (builds the extension first).
import { SHOTS, createReporter, launch, sleep } from './lib.mjs';
import { join } from 'node:path';

const reporter = createReporter();
const { log } = reporter;
const { sw, page, send, video, time, waitNoAd, consoleLines, finish } = await launch(reporter);

// 1. Content script is alive
let r = await send({ type: 'get-state' });
log('content script responds', r.ok && r.state.available, JSON.stringify(r).slice(0, 200));
log('song key detected', !!r.state?.practice?.songKey, r.state?.practice?.songKey);

// 2. Speed
r = await send({ type: 'set-speed', speed: 0.75 });
let rate = await video(() => document.querySelector('video').playbackRate);
log('speed 75% applied to video', rate === 0.75, `playbackRate=${rate}`);
log(
  'speed alone leaves pitch to browser',
  await video(() => document.querySelector('video').preservesPitch),
);

// 3. Pitch (the big open question)
consoleLines.length = 0;
r = await send({ type: 'set-pitch', semitones: 3 });
await sleep(1500);
log('pitch +3 accepted', r.ok && r.state.semitones === 3, JSON.stringify(r.state ?? r));
log('pitch not blocked', !r.state?.pitchBlockedReason, r.state?.pitchBlockedReason ?? '');
const pitchErrors = consoleLines.filter((l) =>
  /resonate|worklet|audio|csp|content security|refused/i.test(l),
);
log(
  'no pitch-related console errors',
  pitchErrors.length === 0,
  pitchErrors.join(' | ').slice(0, 400),
);
const moving1 = await time();
await sleep(1500);
const moving2 = await time();
log(
  'video keeps playing with pitch engine',
  moving2 > moving1 + 0.5,
  `${moving1.toFixed(2)} -> ${moving2.toFixed(2)}`,
);
rate = await video(() => document.querySelector('video').playbackRate);
log('playbackRate preserved with pitch engine', rate === 0.75, `playbackRate=${rate}`);
log(
  'preservesPitch off while engine runs',
  !(await video(() => document.querySelector('video').preservesPitch)),
);

// 4. A-B loop
await send({ type: 'set-pitch', semitones: 0 });
await send({ type: 'set-speed', speed: 1 });
await video(() => {
  document.querySelector('video').currentTime = 20;
});
await sleep(800);
await send({ type: 'loop-ab' });
await sleep(2500);
r = await send({ type: 'loop-ab' });
const loop = r.state?.practice?.loop;
log('A-B loop created', !!loop && r.state.practice.loopEnabled, JSON.stringify(loop));
if (loop) {
  const samples = [];
  for (let i = 0; i < 24; i++) {
    samples.push(await time());
    await sleep(350);
  }
  const outside = samples.filter((t) => t < loop.start - 0.3 || t > loop.end + 0.3);
  const wraps = samples.filter((t, i) => i > 0 && t < samples[i - 1] - 0.5).length;
  log(
    'playback stays inside loop',
    outside.length === 0,
    `range ${loop.start.toFixed(1)}-${loop.end.toFixed(1)}; outside: ${outside.map((t) => t.toFixed(1))}`,
  );
  log('loop wraps repeatedly', wraps >= 1, `wraps=${wraps}`);
}

// 5. Markers + persistence
await send({ type: 'loop-clear' });
await video(() => {
  document.querySelector('video').currentTime = 30;
});
await sleep(600);
await send({ type: 'marker-add' });
await video(() => {
  document.querySelector('video').currentTime = 60;
});
await sleep(600);
r = await send({ type: 'marker-add' });
log(
  'two markers added',
  r.state?.practice?.markers?.length === 2,
  JSON.stringify(r.state?.practice?.markers?.map((m) => m.time.toFixed(1))),
);
const firstId = r.state.practice.markers[0].id;
await send({ type: 'marker-rename', id: firstId, label: 'Verse' });
await sleep(1000); // let the debounced save run

const stored = await sw.evaluate(async () => {
  const all = await chrome.storage.local.get(null);
  return Object.keys(all);
});
log(
  'markers saved to storage',
  stored.some((k) => k.startsWith('song:')),
  stored.join(', '),
);

await page.reload({ waitUntil: 'domcontentloaded' });
await page
  .waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 30000 })
  .catch(() => {});
await sleep(2500);
await waitNoAd('after reload');
r = await send({ type: 'get-state' });
const mk = r.state?.practice?.markers ?? [];
log(
  'markers restored after reload',
  mk.length === 2 && mk[0].label === 'Verse',
  JSON.stringify(mk.map((m) => [m.label, m.time.toFixed(0)])),
);

// 6. Timeline
await page.evaluate(() =>
  document
    .querySelector('video')
    .play()
    .catch(() => {}),
);
r = await send({ type: 'timeline-toggle' });
log('timeline toggled on', r.state?.timelineVisible === true);
await sleep(500);
const hasHost = await page.evaluate(() => {
  const p = document.querySelector('#movie_player');
  return !!p && Array.from(p.children).some((c) => c.shadowRoot?.querySelector('canvas'));
});
log('timeline canvas mounted in player', hasHost);

// listen for a while so the waveform has something to draw
await page
  .waitForFunction(() => document.querySelector('video').duration > 200, null, { timeout: 30000 })
  .catch(() => {});
await video(() => {
  document.querySelector('video').currentTime = 5;
});
await sleep(800);
const t0 = await time();
await sleep(12000);
r = await send({ type: 'get-state' });
const t1 = await time();
log('audio tap did not break playback', t1 - t0 > 9, `advanced ${(t1 - t0).toFixed(1)}s in ~12s`);
const tapErrors = consoleLines.filter((l) =>
  /resonate|audiocontext|createMediaElementSource|worklet/i.test(l),
);
log('no tap console errors', tapErrors.length === 0, tapErrors.join(' | ').slice(0, 400));

await page.screenshot({ path: join(SHOTS, 'timeline.png') });

// pixel check: does the timeline show waveform (non-uniform white-ish columns)?
const box = await page.evaluate(() => {
  const p = document.querySelector('#movie_player');
  const host = Array.from(p.children).find((c) => c.shadowRoot?.querySelector('canvas'));
  const r = host.shadowRoot.querySelectorAll('canvas')[1].getBoundingClientRect(); // the strip
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
console.log('timeline box', JSON.stringify(box));
const wave = await page.evaluate(() => {
  const p = document.querySelector('#movie_player');
  const host = Array.from(p.children).find((c) => c.shadowRoot?.querySelector('canvas'));
  const c = host.shadowRoot.querySelectorAll('canvas')[1]; // the strip
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let bright = 0;
  for (let i = 0; i < d.length; i += 4)
    if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) bright++;
  return { w: c.width, h: c.height, bright };
});
log('timeline has waveform pixels drawn', wave.bright > 200, JSON.stringify(wave));

// drag on the timeline to create a loop
await send({ type: 'loop-clear' });
if (box.w > 0) {
  await page.mouse.move(box.x + box.w * 0.3, box.y + box.h / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.w * 0.4, box.y + box.h / 2, { steps: 8 });
  await page.mouse.up();
  await sleep(500);
  r = await send({ type: 'get-state' });
  log(
    'drag on timeline creates loop',
    !!r.state?.practice?.loop,
    JSON.stringify(r.state?.practice?.loop),
  );
  const wasPaused = await video(() => document.querySelector('video').paused);
  log('click on timeline did not pause video', !wasPaused);
}

// waveform persisted
await sleep(6000);
const waveKeys = await sw.evaluate(async () =>
  Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith('wave:')),
);
log('waveform saved to storage', waveKeys.length > 0, waveKeys.join(','));
if (waveKeys.length) {
  const nonzero = await sw.evaluate(async (k) => {
    const rec = (await chrome.storage.local.get(k))[k];
    const bin = atob(rec.data);
    let n = 0,
      loud = 0;
    for (let i = 0; i < bin.length; i++) {
      const v = bin.charCodeAt(i);
      if (v > 0) n++;
      if (v > 20) loud++;
    }
    return { buckets: bin.length, heard: n, audible: loud };
  }, waveKeys[0]);
  log(
    'waveform sized for the whole song (not early partial length)',
    nonzero.buckets > 1000,
    `buckets=${nonzero.buckets}`,
  );
  log('recorded real audio (not silence)', nonzero.audible > 30, JSON.stringify(nonzero));
}

console.log('\n--- console lines mentioning resonate/audio (first 15) ---');
console.log(
  consoleLines
    .filter((l) => /resonate|audio|worklet/i.test(l))
    .slice(0, 15)
    .join('\n') || '(none)',
);

await finish();
