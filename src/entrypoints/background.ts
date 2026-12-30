import type { Message } from '@/core/messaging/messages';

const COMMANDS: Record<string, Message> = {
  'speed-down': { type: 'nudge', target: 'speed', direction: -1 },
  'speed-up': { type: 'nudge', target: 'speed', direction: 1 },
  'pitch-down': { type: 'nudge', target: 'pitch', direction: -1 },
  'pitch-up': { type: 'nudge', target: 'pitch', direction: 1 },
  'loop-ab': { type: 'loop-ab' },
  'loop-toggle': { type: 'loop-toggle' },
  'marker-add': { type: 'marker-add' },
  'marker-previous': { type: 'go-previous' },
  'marker-next': { type: 'go-next' },
  'timeline-toggle': { type: 'timeline-toggle' },
};

export default defineBackground(() => {
  browser.commands.onCommand.addListener(async (command) => {
    const message = COMMANDS[command];
    if (!message) return;
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined)
      await browser.tabs.sendMessage(tab.id, message).catch(() => undefined);
  });
});
