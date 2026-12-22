import {
  flashWindow,
  historyMinutes,
  windowMs,
  windowStarts,
  type Flash,
  type FlashResult,
} from './glm';

export class FlashFeed {
  active = $state(false);
  end = $state(0);
  latest = $state(0);
  pending = $state(false);
  partial = $state(false);
  points = $state.raw<Flash[]>([]);
  visible = $state(0);
  status = $derived(
    this.pending ? 'loading' : !this.latest ? 'unavailable' : this.partial ? 'partial' : 'ready',
  );
  private frames = new Map<number, Flash[]>();
  private worker?: Worker;
  private id = 0;
  private timer?: ReturnType<typeof setTimeout>;

  private display() {
    const { points, latest, missing } = flashWindow(this.frames, this.end);
    this.points = points;
    this.latest = latest;
    this.partial = missing.length > 0;
    return missing;
  }

  load(end: number, live: boolean) {
    this.active = true;
    this.end = end;
    const id = ++this.id;
    clearTimeout(this.timer);
    for (const t of this.frames.keys()) {
      if (t < Date.now() - historyMinutes * 60000 - windowMs - 60000) this.frames.delete(t);
    }
    const starts = this.display();
    this.pending = starts.length > 0;
    this.worker?.postMessage({ id, starts: [] });
    if (!this.pending) return;
    // Cached scrubs repaint immediately. Only fetch once the thumb settles.
    this.timer = setTimeout(
      () => {
        try {
          if (!this.worker) {
            this.worker = new Worker(new URL('./glm.worker.ts', import.meta.url), { type: 'module' });
            this.worker.onmessage = ({ data }: MessageEvent<FlashResult>) => {
              if (data.id !== this.id) return;
              if ('done' in data) {
                this.pending = false;
                return;
              }
              this.frames.set(data.start, data.points);
              if (data.start < this.end) this.display();
            };
            this.worker.onerror = () => this.disconnect();
          }
          this.worker.postMessage({ id, starts });
        } catch {
          this.disconnect();
        }
      },
      live ? 0 : 150,
    );
  }

  // During playback, use the hold between steps to fetch only the next
  // minute. Future points remain in the cache until the cursor advances.
  prefetch(end: number) {
    if (!this.worker || this.pending || end <= this.end) return;
    const starts = windowStarts(end).filter((t) => t >= this.end && !this.frames.has(t));
    if (starts.length) this.worker.postMessage({ id: this.id, starts });
  }

  private disconnect() {
    this.worker?.terminate();
    this.worker = undefined;
    this.pending = false;
  }

  stop() {
    this.id++;
    clearTimeout(this.timer);
    this.disconnect();
    this.active = false;
    this.points = [];
    this.latest = 0;
    this.visible = 0;
  }
}
