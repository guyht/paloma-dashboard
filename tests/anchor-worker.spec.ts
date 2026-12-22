import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test } from '@playwright/test';

test('open the installed helm from a device alert and reuse an open helm window', async () => {
  const root = 'https://helm.example/paloma/';
  let existing = false;
  let focused = false;
  let opened: string | undefined;
  let closed = 0;
  let waiting: Promise<void> | undefined;
  const listeners = new Map();
  runInNewContext(readFileSync('scripts/shell-worker.js', 'utf8'), {
    URL,
    SHELL_REVISION: 'test',
    SHELL_FILES: [],
    self: {
      registration: { scope: root },
      addEventListener: (type: string, listener: unknown) => listeners.set(type, listener),
      clients: {
        matchAll: async () => existing ? [{
          url: root + 'index.html',
          async focus() { focused = true; },
        }] : [],
        async openWindow(url: string) { opened = url; },
      },
    },
  });
  function click(tag: string) {
    listeners.get('notificationclick')({
      notification: { tag, close() { closed++; } },
      waitUntil(task: Promise<void>) { waiting = task; },
    });
    return waiting;
  }

  expect(click('unrelated-notice')).toBeUndefined();
  expect(closed).toBe(0);
  await click('paloma-anchor-watch:first');
  expect(opened).toBe(root);
  expect(closed).toBe(1);

  existing = true;
  opened = undefined;
  await click('paloma-anchor-watch:second');
  expect(focused).toBe(true);
  expect(opened).toBeUndefined();
  expect(closed).toBe(2);
});
