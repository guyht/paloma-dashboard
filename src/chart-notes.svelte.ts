import { openDB, type DBSchema } from 'idb';
import type { Point } from './traffic';

export interface ChartNote {
  id: string;
  title: string;
  text: string;
  position: Point;
}

interface NoteDatabase extends DBSchema {
  notes: { key: string; value: ChartNote };
}
const databaseName = 'paloma-helm-chart-notes';
function openNotes() {
  return openDB<NoteDatabase>(databaseName, 1, {
    upgrade(db) {
      db.createObjectStore('notes', { keyPath: 'id' });
    },
  });
}

export class ChartNotes {
  entries = $state.raw<ChartNote[]>([]);
  unavailable = $state(false);
  private channel?: BroadcastChannel;
  private connection?: ReturnType<typeof openNotes>;

  private db() {
    return (this.connection ??= openNotes().catch((error) => {
      this.connection = undefined;
      throw error;
    }));
  }
  private refresh = async () => {
    try {
      const entries = await (await this.db()).getAll('notes');
      this.entries = entries.sort((a, b) => a.title.localeCompare(b.title));
      this.unavailable = false;
    } catch {
      this.unavailable = true;
    }
  };

  connect() {
    this.refresh();
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(databaseName);
      this.channel.onmessage = this.refresh;
    }
    window.addEventListener('focus', this.refresh);
    return () => {
      this.channel?.close();
      this.channel = undefined;
      window.removeEventListener('focus', this.refresh);
    };
  }

  async change(original: ChartNote | undefined, next: ChartNote | undefined) {
    const id = original?.id ?? next?.id;
    if (!id) return;
    const transaction = (await this.db()).transaction('notes', 'readwrite');
    const stored = await transaction.store.get(id);
    if (JSON.stringify(stored) !== JSON.stringify(original)) {
      await transaction.done;
      await this.refresh();
      throw Error('This note changed in another tab. Reopen it before saving.');
    }
    await Promise.all([
      next ? transaction.store.put(next) : transaction.store.delete(id),
      transaction.done,
    ]);
    await this.refresh();
    this.channel?.postMessage(id);
  }
}
