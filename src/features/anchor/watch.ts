import { bearing, distance, type LatLon } from '../../lib/geo/distance';

export type WatchState = 'idle' | 'armed' | 'alarm';

export interface Watch {
  state: WatchState;
  anchor: LatLon | null;
  radius: number;
  fromAnchor: number | null;
  toBoundary: number | null;
  bearing: number | null;
  drift: number | null;
  depth: number | null;
  maxFromAnchor: number | null;
  /** Angular span the boat has swung through, in degrees. */
  swing: number | null;
}

interface Sample {
  at: number;
  pos: LatLon;
}

const DRIFT_WINDOW_MS = 10 * 60 * 1000;

/** The anchor watch as a pure reducer: feed it positions, read the state. */
export class AnchorWatch {
  state: WatchState = 'idle';
  anchor: LatLon | null = null;
  radius = 40;
  depth: number | null = null;
  private history: Sample[] = [];
  private maxFromAnchor: number | null = null;

  get snapshot(): Watch {
    const last = this.history.at(-1)?.pos ?? null;
    const fromAnchor = this.anchor && last ? distance(this.anchor, last) : null;
    const drift = this.computeDrift();
    const swing = this.computeSwing();
    return {
      state: this.state,
      anchor: this.anchor,
      radius: this.radius,
      fromAnchor,
      toBoundary: fromAnchor === null ? null : Math.max(0, this.radius - fromAnchor),
      bearing: this.anchor && last ? bearing(this.anchor, last) : null,
      drift,
      depth: this.depth,
      maxFromAnchor: this.maxFromAnchor,
      swing
    };
  }

  arm(at: LatLon, radius = this.radius) {
    this.anchor = at;
    this.radius = radius;
    this.state = 'armed';
    this.maxFromAnchor = 0;
    this.history = []; // old track belongs to the previous anchorage
    this.history.push({ at: Date.now(), pos: at });
  }

  disarm() {
    this.state = 'idle';
    this.anchor = null;
    this.history = [];
    this.maxFromAnchor = null;
  }

  setRadius(radius: number) {
    this.radius = Math.max(1, radius);
    if (this.state === 'armed' && this.exceedsBoundary()) this.state = 'alarm';
  }

  /** Feed the current position. Returns true when the state changed. */
  update(pos: LatLon, depth: number | null = this.depth, now = Date.now()): boolean {
    if (depth !== null) this.depth = depth;
    if (this.state === 'idle' || !this.anchor) return false;

    const before = this.state;
    this.history.push({ at: now, pos });
    // keep only the drift window plus one sample on each side
    const cutoff = now - DRIFT_WINDOW_MS;
    while (this.history.length > 1 && this.history[0].at < cutoff) this.history.shift();

    const d = distance(this.anchor, pos);
    this.maxFromAnchor = this.maxFromAnchor === null ? d : Math.max(this.maxFromAnchor, d);
    this.state = d > this.radius ? 'alarm' : 'armed';
    return before !== this.state;
  }

  /**
   * How far the boat has swung around the anchor, in degrees.
   *
   * The widest angular separation between any two bearings in the window, not
   * the difference between the first and last: a boat that swings out and back
   * has still used the whole arc, and that is what the rode and the depth
   * allowance have to cover.
   */
  private computeSwing(): number | null {
    if (!this.anchor || this.history.length < 2) return null;
    const bearings = this.history.map((s) => bearing(this.anchor!, s.pos));
    let widest = 0;
    for (let i = 0; i < bearings.length; i++) {
      for (let j = i + 1; j < bearings.length; j++) {
        let d = Math.abs(bearings[i] - bearings[j]) * (180 / Math.PI);
        if (d > 180) d = 360 - d;
        if (d > widest) widest = d;
      }
    }
    return widest;
  }

  /** Distance travelled in the last ten minutes, or null without enough history. */
  private computeDrift(): number | null {
    if (this.history.length < 2) return null;
    const now = this.history.at(-1)!;
    const window = this.history.find((s) => s.at >= now.at - DRIFT_WINDOW_MS);
    if (!window || window === now) return null;
    return distance(window.pos, now.pos);
  }

  private exceedsBoundary(): boolean {
    const last = this.history.at(-1)?.pos;
    return !!(this.anchor && last && distance(this.anchor, last) > this.radius);
  }
}
