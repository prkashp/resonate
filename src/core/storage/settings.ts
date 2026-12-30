const TIMELINE_KEY = 'settings:timeline';

export async function loadTimelineVisible(): Promise<boolean> {
  const stored = await browser.storage.local.get(TIMELINE_KEY);
  return stored[TIMELINE_KEY] === true;
}

export async function saveTimelineVisible(visible: boolean): Promise<void> {
  await browser.storage.local.set({ [TIMELINE_KEY]: visible });
}
