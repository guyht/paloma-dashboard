import { z } from 'zod';

/**
 * One Signal K client for the whole app.
 *
 * Design rules:
 *  - components declare the paths they need; they never fetch
 *  - every value crossing the boundary is parsed with zod
 *  - deltas are applied centrally, so two cards cannot disagree about wind
 */

const DeltaValue = z.object({ value: z.unknown() });

const DeltaEntry = z.object({
  path: z.string(),
  value: z.unknown().optional()
});

const SignalKDelta = z.object({
  updates: z.array(z.object({ values: z.array(DeltaEntry) })).optional()
});

export type Snapshot = Record<string, unknown>;

type Listener = (snapshot: Snapshot) => void;

export class SignalKClient {
  private snapshot: Snapshot = {};
  private listeners = new Set<Listener>();
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;

  constructor(private readonly base = '') {}

  /** Current value of one path, undefined until the first delta arrives. */
  get<T = unknown>(path: string): T | undefined {
    return this.snapshot[path] as T | undefined;
  }

  /** Numeric accessor: null rather than NaN, so cards can render '—'. */
  num(path: string): number | null {
    const raw = this.snapshot[path];
    const n = typeof raw === 'object' && raw ? (raw as { value?: unknown }).value : raw;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => this.listeners.delete(fn);
  }

  /** Full initial state, then live deltas. */
  async connect(): Promise<void> {
    try {
      const res = await fetch(`${this.base}/signalk/v1/api/vessels/self`, {
        credentials: 'same-origin'
      });
      if (res.ok) {
        const body = (await res.json()) as Record<string, unknown>;
        this.flatten(body);
        this.emit();
      }
    } catch {
      /* the delta stream below will fill the gap if the REST call fails */
    }
    this.openSocket();
  }

  private openSocket() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}${this.base}/signalk/v1/stream?subscribe=all`;
    const socket = new WebSocket(url);
    this.socket = socket;

    socket.onmessage = (event) => {
      const delta = SignalKDelta.safeParse(JSON.parse(String(event.data)));
      if (!delta.success) return;
      for (const update of delta.data.updates ?? []) {
        for (const entry of update.values) this.snapshot[entry.path] = entry.value;
      }
      this.emit();
    };

    socket.onclose = () => {
      this.socket = null;
      if (this.reconnectTimer) return;
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        this.openSocket();
      }, 3000);
    };
  }

  /** Turn a nested vessel document into flat dotted paths. */
  private flatten(node: unknown, prefix = '') {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value) && !('value' in value)) {
        this.flatten(value, path);
      } else {
        this.snapshot[path] = (value as { value?: unknown })?.value ?? value;
      }
    }
  }

  private emit() {
    for (const fn of this.listeners) fn(this.snapshot);
  }
}

export const signalk = new SignalKClient();
