/** Picks the media element the user is most likely practising with. */
export function findPrimaryMedia(root: ParentNode = document): HTMLMediaElement | null {
  const candidates = Array.from(root.querySelectorAll<HTMLMediaElement>('video, audio')).filter(
    (el) => el.readyState > 0 || el.src !== '' || el.currentSrc !== '',
  );
  if (candidates.length === 0) return null;
  // Prefer a playing element, then the one with the longest duration.
  const sorted = candidates.sort((a, b) => {
    if (a.paused !== b.paused) return a.paused ? 1 : -1;
    return (
      (Number.isFinite(b.duration) ? b.duration : 0) -
      (Number.isFinite(a.duration) ? a.duration : 0)
    );
  });
  return sorted[0] ?? null;
}

/** Protected (EME) media outputs silence through Web Audio, so we must not route it. */
export function isProtectedMedia(el: HTMLMediaElement): boolean {
  return el.mediaKeys != null;
}
