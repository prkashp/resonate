import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

const require = createRequire(import.meta.url);

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-svelte'],
  manifest: {
    name: 'Resonate',
    description:
      'Practice tool: change pitch and speed, and loop sections of online audio and video.',
    // Least-privilege: host access is requested at runtime, not at install time.
    permissions: ['storage', 'activeTab'],
    host_permissions: ['*://*.youtube.com/*'],
    web_accessible_resources: [
      { resources: ['soundtouch-processor.js'], matches: ['*://*.youtube.com/*'] },
    ],
    commands: {
      'speed-down': { description: 'Slower' },
      'speed-up': { description: 'Faster' },
      'pitch-down': { description: 'Transpose down a semitone' },
      'pitch-up': { description: 'Transpose up a semitone' },
      'loop-ab': { description: 'Set loop start, then end, then clear' },
      'loop-toggle': { description: 'Turn the loop on or off' },
      'marker-add': { description: 'Add a marker here' },
      'marker-previous': { description: 'Back to the previous marker' },
      'marker-next': { description: 'Forward to the next marker' },
      'timeline-toggle': { description: 'Show or hide the waveform timeline' },
    },
  },
  hooks: {
    // Ship the SoundTouch AudioWorklet processor as a plain file the page can load.
    'build:publicAssets': (wxt, files) => {
      const src = require.resolve('@soundtouchjs/audio-worklet/processor');
      const out = resolve(wxt.config.wxtDir, 'generated-public');
      mkdirSync(out, { recursive: true });
      copyFileSync(src, resolve(out, 'soundtouch-processor.js'));
      files.push({
        absoluteSrc: resolve(out, 'soundtouch-processor.js'),
        relativeDest: 'soundtouch-processor.js',
      });
    },
  },
});
