import type { TrafficContact } from './traffic';

export interface TrafficIncident {
  id: string;
  name: string;
  state: 'danger' | 'cleared' | 'unavailable';
  basis: 'approach' | 'range';
  range?: number;
  cpa?: number;
  seconds?: number;
  silencedUntil?: number;
}

const acknowledgementTime = 60_000;

export class TrafficIncidents {
  private vessel = '';
  private byContact = new Map<string, TrafficIncident>();

  update(
    contacts: TrafficContact[],
    vessel: string,
    basis: TrafficIncident['basis'],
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
      const prior = this.byContact.get(target.id);
      next.set(target.id, {
        id: target.id,
        name: target.name,
        state: 'danger',
        basis,
        range: metrics?.range,
        cpa: metrics?.cpa,
        seconds: metrics?.seconds,
        silencedUntil:
          prior?.state === 'danger' ? prior.silencedUntil : undefined,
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
