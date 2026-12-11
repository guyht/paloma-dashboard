import type { Page } from '@playwright/test';

export async function installAudioProbe(page: Page) {
  await page.addInitScript(() => {
    class AudioProbe {
      currentTime = 0;
      state = 'suspended';
      onstatechange?: () => void;
      destination = {};
      async resume() {
        this.state = 'running';
        this.onstatechange?.();
      }
      async close() {
        this.state = 'closed';
      }
      createOscillator() {
        return {
          frequency: { value: 0 },
          connect() {},
          disconnect() {},
          start() {
            document.body.dataset.tones = String(
              Number(document.body.dataset.tones ?? 0) + 1,
            );
          },
          stop(at?: number) {
            if (at === undefined) {
              document.body.dataset.stoppedTones = String(
                Number(document.body.dataset.stoppedTones ?? 0) + 1,
              );
            }
          },
        };
      }
      createGain() {
        return {
          connect() {},
          disconnect() {},
          gain: { setValueAtTime() {}, linearRampToValueAtTime() {} },
        };
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: AudioProbe });
  });
}
