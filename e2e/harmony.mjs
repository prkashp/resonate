// Harmony test: on a real song with a known key, the strip should show a sensible key,
// changing chords, and a working all / fewer / off button.
// Default track: "Never Gonna Give You Up" (A♭ major, relative minor F minor).
// Other tracks: VIDEO=<url> EXPECT_KEYS="C major,A minor" node e2e/harmony.mjs
import { SHOTS, createReporter, launch, sleep } from './lib.mjs';
import { join } from 'node:path';

const EXPECT_KEYS = (process.env.EXPECT_KEYS || 'A♭ major,F minor').split(',').map((k) => k.trim());

const reporter = createReporter();
const { log } = reporter;
const { sw, page, send, video, waitNoAd, consoleLines, finish } = await launch(reporter);

await waitNoAd('before harmony');
await video(() => {
  document.querySelector('video').currentTime = 0;
});
let r = await send({ type: 'timeline-toggle' });
log('timeline on', r.state?.timelineVisible === true);

const chordsSeen = new Set();
const notesSeen = new Set();
let last;
const LISTEN_SECONDS = Number(process.env.LISTEN_SECONDS || 60);
for (let i = 0; i < LISTEN_SECONDS / 2; i++) {
  await sleep(2000);
  r = await send({ type: 'get-state' });
  last = r.state?.practice?.harmony;
  if (last?.chord && last.chord !== '–') chordsSeen.add(last.chord);
  if (last?.note) notesSeen.add(last.note);
  if (i % 5 === 4)
    console.log(
      `  t=${(await video(() => document.querySelector('video').currentTime)).toFixed(0)}s`,
      JSON.stringify(last),
    );
}

console.log('chords seen:', [...chordsSeen].join(' '));
console.log('notes seen:', [...notesSeen].slice(0, 12).join(' '));
log('reads something from the audio', !!last && last.key !== 'listening…', JSON.stringify(last));
log(
  'chords change over time (3 or more different)',
  chordsSeen.size >= 3,
  [...chordsSeen].join(' '),
);
const key = (last?.key ?? '').replace('?', '');
log(`key is ${EXPECT_KEYS.join(' or ')}`, EXPECT_KEYS.includes(key), `got "${last?.key}"`);
console.log('page title:', await page.title());

// Transposed: the strip should show the song's key and what you hear.
await send({ type: 'set-pitch', semitones: 2 });
await sleep(2500);
r = await send({ type: 'get-state' });
const shifted = r.state?.practice?.harmony;
log(
  'shows original and heard key when transposed',
  /→/.test(shifted?.key ?? ''),
  JSON.stringify(shifted),
);
await send({ type: 'set-pitch', semitones: 0 });
await sleep(1500);

// A mid-roll ad can start while listening. Wait it out so the checks below see the song.
await waitNoAd('after listening');

// Chord history is saved with the song.
await sleep(6000);
const saved = await sw.evaluate(async () => {
  const all = await chrome.storage.local.get(null);
  const key = Object.keys(all).find((k) => k.startsWith('harm:'));
  if (!key || !all[key].chords) return null;
  const bin = atob(all[key].chords.data);
  let heard = 0;
  for (let i = 0; i < bin.length; i++) if (bin.charCodeAt(i) > 1) heard++;
  return { buckets: bin.length, chordBuckets: heard };
});
log('chord history saved with the song', !!saved && saved.chordBuckets > 20, JSON.stringify(saved));

// Go back partway so there is a "passed" part and an "ahead" part, then look at each mode.
await video(() => {
  document.querySelector('video').currentTime = 30;
});
await sleep(1500);
const box = await page.evaluate(() => {
  const p = document.querySelector('#movie_player');
  const host = Array.from(p.children).find((c) => c.shadowRoot?.querySelector('canvas'));
  const r = host.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
const mode = () =>
  sw.evaluate(
    async () =>
      (await chrome.storage.local.get('settings:chordMode'))['settings:chordMode'] ?? 'all',
  );
const shoot = (name) =>
  page.screenshot({
    path: join(SHOTS, name),
    clip: { x: 0, y: Math.max(0, box.y - 60), width: 920, height: box.h + 120 },
  });
const pressButton = async () => {
  await page.mouse.click(box.x + box.w - 6 - 52, box.y + 11);
  await sleep(600);
};

await waitNoAd('before chord row checks');

await shoot('chords-all.png');
log('chord mode starts as "all"', (await mode()) === 'all');
await pressButton();
log('button switches to "fewer"', (await mode()) === 'fewer', await mode());
await shoot('chords-fewer.png');
await pressButton();
log('button switches to "off"', (await mode()) === 'off', await mode());
await shoot('chords-off.png');
await pressButton();
log('button goes back to "all"', (await mode()) === 'all', await mode());
const paused = await video(() => document.querySelector('video').paused);
log('pressing the button does not pause the video', !paused);

await page.screenshot({ path: join(SHOTS, 'harmony.png') });
const errors = consoleLines.filter((l) => /\[(error|pageerror)\].*(resonate|harmony)/i.test(l));
log('no console errors from the extension', errors.length === 0, errors.join(' | ').slice(0, 300));
await finish();
