// Ground-truth test: a generated song with a known progression (C, G, Am, F in C major),
// played on a fake YouTube page. We know the right answers, so this measures accuracy and also
// exercises the Dock-style chord row, the all / fewer / off button, and saving.
import { SHOTS, createReporter, launch, sleep } from './lib.mjs';
import { chordCode, installFakeYouTube, synthSong } from './fixtures.mjs';
import { join } from 'node:path';

const PROGRESSION = [
  { root: 0, minor: false }, // C
  { root: 7, minor: false }, // G
  { root: 9, minor: true }, // Am
  { root: 5, minor: false }, // F
];
const SECONDS_PER_CHORD = 2;
const wav = synthSong({ progression: PROGRESSION, secondsPerChord: SECONDS_PER_CHORD, repeats: 8 });

const reporter = createReporter();
const { log } = reporter;
const { sw, page, send, video, consoleLines, finish } = await launch(reporter, {
  video: 'https://www.youtube.com/watch?v=SYNTHETIC1',
  setup: (ctx) => installFakeYouTube(ctx, wav),
});

await video(() => {
  document.querySelector('video').currentTime = 0;
});
let r = await send({ type: 'timeline-toggle' });
log('timeline on', r.state?.timelineVisible === true);

// Listen to the whole song (64 s).
const seen = new Set();
for (let i = 0; i < 31; i++) {
  await sleep(2000);
  r = await send({ type: 'get-state' });
  const h = r.state?.practice?.harmony;
  if (h?.chord && h.chord !== '–') seen.add(h.chord);
}
const last = r.state?.practice?.harmony;
console.log('chords seen:', [...seen].join(' '));
log(
  'finds all four chords',
  ['C', 'G', 'Am', 'F'].every((c) => seen.has(c)),
  [...seen].join(' '),
);
log('key is C major', last?.key === 'C major', `got "${last?.key}"`);

// Measure accuracy against the truth, from the chord history the extension saved.
await sleep(6000);
const record = await sw.evaluate(async () => {
  const all = await chrome.storage.local.get(null);
  const key = Object.keys(all).find((k) => k.startsWith('harm:'));
  return key ? all[key] : null;
});
let correct = 0;
let counted = 0;
if (record?.chords) {
  const bytes = Buffer.from(record.chords.data, 'base64');
  for (let i = 0; i < bytes.length; i++) {
    const code = bytes[i];
    if (code === 0) continue; // not heard
    const t = i * 0.5;
    if (t % SECONDS_PER_CHORD < 0.75) continue; // let the detector settle after a change
    const truth = PROGRESSION[Math.floor(t / SECONDS_PER_CHORD) % PROGRESSION.length];
    counted++;
    if (code === chordCode(truth)) correct++;
  }
}
const accuracy = counted ? correct / counted : 0;
log(
  'chord accuracy against the known progression is at least 85%',
  counted > 40 && accuracy >= 0.85,
  `${correct}/${counted} = ${(accuracy * 100).toFixed(0)}%`,
);

// The Dock-style row.
const box = await page.evaluate(() => {
  const p = document.querySelector('#movie_player');
  const host = Array.from(p.children).find((c) => c.shadowRoot?.querySelector('canvas'));
  const r = host.shadowRoot.querySelectorAll('canvas')[1].getBoundingClientRect(); // the strip
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
const lensPixels = () =>
  page.evaluate(() => {
    const p = document.querySelector('#movie_player');
    const host = Array.from(p.children).find((c) => c.shadowRoot?.querySelector('canvas'));
    const c = host.shadowRoot.querySelectorAll('canvas')[0];
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });
log('Dock row is drawn in "all" mode', (await lensPixels()) > 500, `pixels=${await lensPixels()}`);

await video(() => {
  document.querySelector('video').currentTime = 20.5;
});
await sleep(300);
const sought = await video(() => document.querySelector('video').currentTime);
log('seeking works on the fake page', sought > 20, `t=${sought.toFixed(1)}`);
for (let i = 0; i < 6; i++) {
  await sleep(i === 0 ? 1200 : 450);
  await page.screenshot({
    path: join(SHOTS, `synthetic-dock-${i}.png`),
    clip: { x: 0, y: Math.max(0, box.y - 70), width: 880, height: box.h + 80 },
  });
}

// The button.
const mode = () =>
  sw.evaluate(
    async () =>
      (await chrome.storage.local.get('settings:chordMode'))['settings:chordMode'] ?? 'all',
  );
const press = async () => {
  await page.mouse.click(box.x + box.w - 6 - 52, box.y + 11);
  await sleep(600);
};
await press();
log('button: fewer', (await mode()) === 'fewer', await mode());
log('Dock row hidden in "fewer"', (await lensPixels()) === 0);
await page.screenshot({
  path: join(SHOTS, 'synthetic-fewer.png'),
  clip: { x: 0, y: Math.max(0, box.y - 70), width: 880, height: box.h + 80 },
});
await press();
log('button: off', (await mode()) === 'off', await mode());
await press();
log('button: back to all', (await mode()) === 'all', await mode());
log(
  'video still playing after button presses',
  !(await video(() => document.querySelector('video').paused)),
);

const errors = consoleLines.filter((l) => /\[(error|pageerror)\].*(resonate|harmony)/i.test(l));
log('no console errors from the extension', errors.length === 0, errors.join(' | ').slice(0, 300));
await finish();
