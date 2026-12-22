import { aisLostAfter } from './ais-lifetime';
import type { Target } from './traffic';
import type { WatchedContact } from './watched-traffic';

interface WatchedReport extends WatchedContact {
  time: number;
  dismissed?: boolean;
}

export class WatchedTrafficLoss {
  private vessel = '';
  private reports = new Map<string, WatchedReport>();

  update(
    watched: WatchedContact[],
    targets: Target[],
    vessel: string,
    now: number,
  ) {
    if (vessel !== this.vessel) {
      this.reports.clear();
      this.vessel = vessel;
    }
    const reported = new Map(targets.map((target) => [target.id, target]));
    const next = new Map<string, WatchedReport>();
    for (const entry of watched) {
      const target = reported.get(entry.id);
      const prior = this.reports.get(entry.id);
      if (target && (!prior || target.time > prior.time)) {
        next.set(entry.id, {
          id: entry.id,
          name: target.name,
          time: target.time,
        });
      } else if (prior) next.set(entry.id, prior);
    }
    this.reports = next;
    return this.active(now);
  }

  dismiss(id: string, now: number) {
    const report = this.reports.get(id);
    if (report) this.reports.set(id, { ...report, dismissed: true });
    return this.active(now);
  }

  private active(now: number) {
    return [...this.reports.values()]
      .filter(
        (report) => !report.dismissed && now - report.time >= aisLostAfter,
      )
      .sort((a, b) => b.time - a.time || a.name.localeCompare(b.name));
  }
}
