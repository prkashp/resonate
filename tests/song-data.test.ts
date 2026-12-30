import { describe, expect, it } from 'vitest';
import { sanitizeSongData, songKeyFromUrl } from '@/core/storage/song-data';

describe('sanitizeSongData', () => {
  it('returns empty data for junk', () => {
    for (const junk of [null, undefined, 5, 'x', []]) {
      expect(sanitizeSongData(junk)).toEqual({ markers: [], loop: null, loopEnabled: false });
    }
  });
  it('keeps valid data and sorts markers', () => {
    const data = sanitizeSongData({
      markers: [
        { id: 'b', time: 9, label: 'Chorus' },
        { id: 'a', time: 2, label: '' },
      ],
      loop: { start: 2, end: 9 },
      loopEnabled: true,
    });
    expect(data.markers.map((x) => x.id)).toEqual(['a', 'b']);
    expect(data.loop).toEqual({ start: 2, end: 9 });
    expect(data.loopEnabled).toBe(true);
  });
  it('drops malformed and duplicate markers', () => {
    const data = sanitizeSongData({
      markers: [
        { id: 'a', time: 1 },
        { id: 'a', time: 2, label: '' },
        { id: 3, time: 2, label: '' },
        { id: 'c', time: -4, label: '' },
        { id: 'd', time: 'x', label: '' },
        null,
      ],
    });
    expect(data.markers).toEqual([{ id: 'a', time: 1, label: '' }]);
  });
  it('cannot be enabled without a valid loop', () => {
    expect(sanitizeSongData({ loop: { start: 5, end: 5 }, loopEnabled: true }).loopEnabled).toBe(
      false,
    );
  });
  it('caps long labels', () => {
    const data = sanitizeSongData({ markers: [{ id: 'a', time: 1, label: 'x'.repeat(500) }] });
    expect(data.markers[0]?.label).toHaveLength(80);
  });
});

describe('songKeyFromUrl', () => {
  it('reads watch URLs', () => {
    expect(songKeyFromUrl('https://www.youtube.com/watch?v=abc123&t=5')).toBe('yt:abc123');
  });
  it('reads music.youtube.com', () => {
    expect(songKeyFromUrl('https://music.youtube.com/watch?v=xyz')).toBe('yt:xyz');
  });
  it('reads shorts', () => {
    expect(songKeyFromUrl('https://www.youtube.com/shorts/Ab_-1')).toBe('yt:Ab_-1');
  });
  it('is null on the home page', () => {
    expect(songKeyFromUrl('https://www.youtube.com/')).toBeNull();
  });
  it('is null on other sites and lookalikes', () => {
    expect(songKeyFromUrl('https://example.com/watch?v=abc')).toBeNull();
    expect(songKeyFromUrl('https://notyoutube.com/watch?v=abc')).toBeNull();
    expect(songKeyFromUrl('garbage')).toBeNull();
  });
});
