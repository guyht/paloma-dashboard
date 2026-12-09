import { z } from 'zod';

/**
 * One Signal K client for the whole app.
 *
 * Design rules:
 *  - components declare the paths they need; they never fetch
 *  - every value crossing the boundary is parsed with zod
 *  - deltas are applied centrally, so two cards cannot disagree about wind
 */

const DeltaEntry = z.object({
  path: z.string(),
  value: z.unknown().optional()
});

const SignalKDelta = z.object({
  updates: z.array(z.object({ values: z.array(DeltaEntry) })).optional()
});

export type Snapshot = Record<string, unknown>;

/* Paths whose arrival means the helm is genuinely live, rather than merely
 * connected to a socket that has said nothing yet. */
const KNOWN_HINT: Record<string, true> = {
  'navigation.position': true,
  'environment.wind.speedTrue': true,
  'environment.depth.belowKeel': true,
  'navigation.speedOverGround': true
};

type Listener = (snapshot: Snapshot) => void;

export class SignalKClient {
  private snapshot: Snapshot = {};
  private listeners = new Set<Listener>();
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  /** Bumped on every applied update. Runes cannot see a mutated object, so
   *  components read this to know the snapshot moved. */
  revision = 0;
  /** True once real navigation/environment data has arrived. */
  hasData = false;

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

  /** String accessor for enumerated paths - controller mode, AC source, names. */
  text(path: string): string | null {
    const raw = this.snapshot[path];
    const v = typeof raw === 'object' && raw ? (raw as { value?: unknown }).value : raw;
    return typeof v === 'string' ? v : null;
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
        for (const entry of update.values) {
          if (entry.path in KNOWN_HINT) this.hasData = true;
          this.store(entry.path, entry.value);
        }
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

  /** Store a value, expanding position-like objects into dotted paths so
   *  'navigation.position.latitude' works whether it arrived as a delta object
   *  or as a nested REST document. */
  private store(path: string, value: unknown) {
    const inner = (value as { value?: unknown })?.value ?? value;
    this.snapshot[path] = inner;
    if (inner && typeof inner === 'object') {
      const o = inner as Record<string, unknown>;
      if (typeof o.latitude === 'number') this.snapshot[`${path}.latitude`] = o.latitude;
      if (typeof o.longitude === 'number') this.snapshot[`${path}.longitude`] = o.longitude;
    }
  }

  /** Turn a nested vessel document into flat dotted paths. */
  private flatten(node: unknown, prefix = '') {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value) && !('value' in value)) {
        this.flatten(value, path);
      } else {
        this.store(path, value);
      }
    }
  }

  private emit() {
    this.revision++;
    for (const fn of this.listeners) fn(this.snapshot);
  }
}

export const signalk = new SignalKClient();
