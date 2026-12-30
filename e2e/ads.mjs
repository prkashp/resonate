// Ad test: while an ad plays, loops, markers and waveform recording must stay out of the way.
// YouTube ads cannot be summoned on demand, so this fakes one with the class YouTube uses.
import { createReporter, launch, sleep } from './lib.mjs';

const reporter = createReporter();
const { log } = reporter;
const { sw, page, send, finish } = await launch(reporter);

const T = () => page.evaluate(() => document.querySelector('video').currentTime);
const ad = (on) =>
  page.evaluate(
    (on) => document.querySelector('#movie_player').classList.toggle('ad-showing', on),
    on,
  );
await page.evaluate(() => {
  document.querySelector('video').currentTime = 20;
});
await sleep(500);
await send({ type: 'loop-ab' });
await sleep(2000);
let r = await send({ type: 'loop-ab' });
const loop = r.state.practice.loop;
log('loop set on the song', !!loop && r.state.practice.loopEnabled, JSON.stringify(loop));

// An "ad" starts: playback is somewhere past the loop end.
await ad(true);
await page.evaluate(() => {
  document.querySelector('video').currentTime = 40;
});
await sleep(2500);
const t = await T();
log(
  'loop does NOT wrap playback during an ad',
  t > loop.end + 1,
  `t=${t.toFixed(1)} (loop ends ${loop.end.toFixed(1)})`,
);
r = await send({ type: 'marker-add' });
log('marker not added during an ad', r.state.practice.markers.length === 0);
r = await send({ type: 'loop-clear' });
r = await send({ type: 'loop-ab' });
log(
  'A-B press ignored during an ad',
  r.state.practice.pendingStart === null && !r.state.practice.loop,
);
await send({ type: 'timeline-toggle' });
await sleep(1500);
await sleep(7000);
const waveDuringAd = await sw.evaluate(async () => {
  const a = await chrome.storage.local.get(null);
  const k = Object.keys(a).find((k) => k.startsWith('wave:'));
  return k
    ? atob(a[k].data)
        .split('')
        .filter((c) => c.charCodeAt(0) > 0).length
    : 0;
});
log(
  'nothing recorded to the waveform during an ad',
  waveDuringAd === 0,
  `heard buckets=${waveDuringAd}`,
);

// Ad ends: everything resumes.
await ad(false);
await page.evaluate(() => {
  document.querySelector('video').currentTime = 20;
});
await sleep(500);
await send({ type: 'loop-ab' });
await sleep(2000);
r = await send({ type: 'loop-ab' });
const loop2 = r.state.practice.loop;
log('loop works again after the ad', !!loop2, JSON.stringify(loop2));
await sleep(5000);
const t2 = await T();
log('and wraps again', t2 <= loop2.end + 0.5, `t=${t2.toFixed(1)}`);
await sleep(7000);
const waveAfter = await sw.evaluate(async () => {
  const a = await chrome.storage.local.get(null);
  const k = Object.keys(a).find((k) => k.startsWith('wave:'));
  return k
    ? atob(a[k].data)
        .split('')
        .filter((c) => c.charCodeAt(0) > 0).length
    : 0;
});
log('waveform records again after the ad', waveAfter > 0, `heard buckets=${waveAfter}`);
await finish();
