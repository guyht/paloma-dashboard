import type { TrafficContact } from './traffic';
import type { TrafficLogEntry, TrafficLogEvent } from './traffic-log';
import { resourceId } from './resource-id';

export interface TrafficIncident extends TrafficLogEntry {
  id: string;
  state: 'danger' | 'cleared' | 'unavailable';
  silencedUntil?: number;
}

const acknowledgementTime = 60_000;

export class TrafficIncidents {
  private vessel = '';
  private byContact = new Map<string, TrafficIncident>();
  constructor(
    private readonly onlog: (event: TrafficLogEvent) => void = () => {},
  ) {}

  update(
    contacts: TrafficContact[],
    vessel: string,
    basis: TrafficIncident['basis'],
    now = Date.now(),
  ) {
    if (vessel !== this.vessel) {
      this.byContact.clear();
      this.vessel = vessel;
    }
    const current = new Map(
      contacts.map((contact) => [contact.target.id, contact]),
    );
    const next = new Map<string, TrafficIncident>();
    for (const { target, assessment, metrics } of contacts) {
      if (assessment !== 'danger') continue;
      const previous = this.byContact.get(target.id);
      const prior = previous?.state === 'danger' ? previous : undefined;
      const entry: TrafficLogEntry = {
        key: prior?.key ?? resourceId(),
        startedAt: prior?.startedAt ?? now,
        name: target.name,
        basis,
        range: metrics?.range,
        cpa: metrics?.cpa,
        seconds: metrics?.seconds,
      };
      if (!prior) this.onlog({ kind: 'danger', entry });
      next.set(target.id, {
        ...entry,
        id: target.id,
        state: 'danger',
        silencedUntil: prior?.silencedUntil,
      });
    }
    for (const [id, previous] of this.byContact) {
      if (next.has(id) || previous.silencedUntil !== undefined) continue;
      const contact = current.get(id);
      next.set(id, {
        ...previous,
        state:
          !contact || contact.assessment === 'unknown'
            ? 'unavailable'
            : 'cleared',
      });
    }
    this.byContact = next;
    return this.list();
  }

  acknowledge(id: string, now: number) {
    const incident = this.byContact.get(id);
    if (incident)
      this.onlog({ kind: 'acknowledgement', key: incident.key, at: now });
    if (incident?.state === 'danger') {
      this.byContact.set(id, {
        ...incident,
        silencedUntil: now + acknowledgementTime,
      });
    } else {
      this.byContact.delete(id);
    }
    return this.list();
  }

  private list() {
    return [...this.byContact.values()].sort((a, b) => {
      const rank = Number(b.state === 'danger') - Number(a.state === 'danger');
      const time = (a.seconds ?? Infinity) - (b.seconds ?? Infinity);
      const range = (a.range ?? Infinity) - (b.range ?? Infinity);
      return rank || time || range || a.name.localeCompare(b.name);
    });
  }
}
