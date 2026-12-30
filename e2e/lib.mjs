// Shared setup for the browser tests: loads the built extension into a real Chromium,
// opens a YouTube video, and gives the tests helpers to drive and check it.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const EXT = join(root, '.output', 'chrome-mv3');
export const SHOTS = join(root, 'e2e', 'out');
export const VIDEO = process.env.VIDEO || 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Branded Chrome ignores --load-extension, so use Chromium / Chrome for Testing from Playwright. */
function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const bases = [
    join(homedir(), 'Library', 'Caches', 'ms-playwright'),
    join(homedir(), '.cache', 'ms-playwright'),
  ];
  for (const base of bases) {
    if (!existsSync(base)) continue;
    for (const dir of readdirSync(base)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort()
      .reverse()) {
      const candidates = [
        ...['chrome-mac-arm64', 'chrome-mac-x64', 'chrome-mac'].map((a) =>
          join(
            base,
            dir,
            a,
            'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
          ),
        ),
        join(base, dir, 'chrome-linux64', 'chrome'),
        join(base, dir, 'chrome-linux', 'chrome'),
      ];
      const found = candidates.find(existsSync);
      if (found) return found;
    }
  }
  throw new Error(
    'No Chromium found. Run `npx playwright-core install chromium`, or set CHROME_PATH.',
  );
}

export function createReporter() {
  const results = [];
  const log = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
  };
  return { results, log };
}

/** Starts Chromium with the extension and opens the video, ready to play. */
export async function launch({ results, log }, { video: videoUrl = VIDEO, setup } = {}) {
  if (!existsSync(join(EXT, 'manifest.json'))) {
    throw new Error(`Build the extension first (npm run build): ${EXT} not found.`);
  }
  mkdirSync(SHOTS, { recursive: true });

  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'resonate-e2e-')), {
    executablePath: findChrome(),
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: [
      '--headless=new', // new headless supports extensions, and no window pops up
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
    ],
  });

  const consoleLines = [];
  ctx.on('page', (p) => {
    p.on('console', (m) => consoleLines.push(`[${m.type()}] ${m.text()}`));
    p.on('pageerror', (e) => consoleLines.push(`[pageerror] ${e.message}`));
  });

  let sw = ctx.serviceWorkers()[0];
  sw ??= await ctx.waitForEvent('serviceworker', { timeout: 15000 }).catch(() => undefined);
  log('extension service worker started', !!sw);
  if (!sw) {
    await ctx.close();
    process.exit(1);
  }

  await setup?.(ctx); // e.g. serve a fake page instead of the real site
  const page = await ctx.newPage();
  await page.goto(videoUrl, { waitUntil: 'domcontentloaded' });
  await page
    .locator('button:has-text("Accept all"), button:has-text("Reject all")')
    .first()
    .click({ timeout: 4000 })
    .catch(() => undefined);

  const ready = await page
    .waitForFunction(
      () => {
        const v = document.querySelector('video');
        return v && v.readyState >= 3 && v.duration > 10;
      },
      null,
      { timeout: 45000 },
    )
    .then(() => true)
    .catch(() => false);
  log('video loaded', ready);
  if (!ready) {
    await page.screenshot({ path: join(SHOTS, 'fail-load.png') });
    await ctx.close();
    process.exit(1);
  }
  await page.evaluate(() =>
    document
      .querySelector('video')
      .play()
      .catch(() => {}),
  );
  await sleep(1500);

  /** Sends a message to the extension's content script, via the service worker. */
  const send = (msg) =>
    sw.evaluate(async (m) => {
      const [tab] = await chrome.tabs.query({ url: '*://*.youtube.com/*' });
      if (!tab) return { ok: false, error: 'no tab' };
      try {
        return await chrome.tabs.sendMessage(tab.id, m);
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    }, msg);

  const video = (fn) => page.evaluate(fn);
  const time = () => video(() => document.querySelector('video').currentTime);

  /** YouTube sometimes serves a real ad (often after a reload). Wait it out so we test the song. */
  const waitNoAd = async (label) => {
    const showing = () => page.evaluate(() => !!document.querySelector('#movie_player.ad-showing'));
    if (!(await showing())) return;
    console.log(`(ad playing: ${label}, waiting for it to end)`);
    for (let i = 0; i < 60 && (await showing()); i++) {
      await page
        .locator('.ytp-skip-ad-button, .ytp-ad-skip-button-modern')
        .first()
        .click({ timeout: 500 })
        .catch(() => {});
      await sleep(1000);
    }
    await sleep(1500);
  };
  await waitNoAd('at start');

  const finish = async () => {
    const failed = results.filter((x) => !x.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    await ctx.close();
    process.exit(failed.length ? 1 : 0);
  };

  return { ctx, sw, page, send, video, time, waitNoAd, consoleLines, finish };
}
