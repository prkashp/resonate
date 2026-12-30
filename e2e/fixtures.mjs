// A fake YouTube page that plays a song we generate ourselves. Because we know exactly what
// chords are in it, tests can measure accuracy, and nothing depends on YouTube's network.

const SAMPLE_RATE = 44100;
const midiToFreq = (midi) => 440 * 2 ** ((midi - 69) / 12);

/**
 * A 16-bit mono WAV of triads, each held for `secondsPerChord`, repeated `repeats` times.
 * Each note has a few harmonics and the root is doubled an octave below, like a simple piano.
 */
export function synthSong({ progression, secondsPerChord = 2, repeats = 8 }) {
  const perChord = Math.round(secondsPerChord * SAMPLE_RATE);
  const total = perChord * progression.length * repeats;
  const samples = new Float32Array(total);

  progression.forEach((chord, k) => {
    const root = 48 + chord.root;
    const notes = [root - 12, root, root + (chord.minor ? 3 : 4), root + 7];
    for (let rep = 0; rep < repeats; rep++) {
      const start = (rep * progression.length + k) * perChord;
      for (let i = 0; i < perChord; i++) {
        const t = i / SAMPLE_RATE;
        let v = 0;
        for (const n of notes) {
          const f = midiToFreq(n);
          for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
        }
        // Short fades so chord changes do not click.
        const fade = Math.min(1, i / 600, (perChord - i) / 600);
        samples[start + i] = v * fade;
      }
    }
  });

  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const data = Buffer.alloc(total * 2);
  for (let i = 0; i < total; i++)
    data.writeInt16LE(Math.round(((samples[i] ?? 0) / peak) * 0.6 * 32767), i * 2);

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const PAGE = `<!doctype html><html><head><title>Synthetic song - YouTube</title>
<style>body{margin:0;background:#202020} #movie_player{position:relative;width:854px;height:480px;background:#000;margin:20px}</style>
</head><body><div id="movie_player" class="html5-video-player"><video src="/synthetic-song.wav" autoplay loop style="width:100%;height:100%"></video></div></body></html>`;

/** Makes https://www.youtube.com/watch?v=... serve the fake page and song. */
export async function installFakeYouTube(ctx, wav) {
  await ctx.route('https://www.youtube.com/**', (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/watch')
      return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
    if (pathname === '/synthetic-song.wav') {
      // Honour byte ranges like a real server, otherwise the browser cannot seek.
      const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '');
      if (!range) {
        return route.fulfill({
          status: 200,
          headers: { 'Accept-Ranges': 'bytes' },
          contentType: 'audio/wav',
          body: wav,
        });
      }
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
      return route.fulfill({
        status: 206,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${wav.length}`,
        },
        contentType: 'audio/wav',
        body: wav.subarray(start, end + 1),
      });
    }
    return route.fulfill({ status: 204, body: '' });
  });
}

/** Chord code as stored by the extension: 2 + root + 12 for minor. 1 means "music, no chord". */
export const chordCode = (chord) => 2 + chord.root + (chord.minor ? 12 : 0);
