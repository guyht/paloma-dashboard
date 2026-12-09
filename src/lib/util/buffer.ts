/**
 * A short rolling window of samples.
 *
 * Used for the depth card's "min 1 h": the helm can only report a minimum over
 * data it actually holds, so the window is honest about its own coverage rather
 * than pretending to a full hour from the first reading.
 */
export class SampleBuffer {
  private samples: Array<{ t: number; v: number }> = [];

  constructor(
    private readonly windowMs: number,
    private readonly intervalMs: number
  ) {}

  push(t: number, v: number): boolean {
    if (!Number.isFinite(v)) return false;
    const last = this.samples.at(-1);
    if (last && t - last.t < this.intervalMs) return false;
    this.samples.push({ t, v });
    this.trim(t);
    return true;
  }

  private trim(now: number) {
    const cutoff = now - this.windowMs;
    while (this.samples.length && this.samples[0].t < cutoff) this.samples.shift();
  }

  values(): number[] {
    return this.samples.map((s) => s.v);
  }

  min(): number | null {
    if (!this.samples.length) return null;
    return this.samples.reduce((lo, s) => (s.v < lo ? s.v : lo), this.samples[0].v);
  }

  /** How much of the window is covered, 0..1. The card uses this to label it. */
  coverage(now: number): number {
    if (this.samples.length < 2) return 0;
    const span = this.samples.at(-1)!.t - this.samples[0].t;
    return Math.min(1, span / this.windowMs);
  }
}
