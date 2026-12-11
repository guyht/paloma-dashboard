export interface WatchedContact {
  id: string;
  name: string;
}

export function readWatchedContacts(saved: string | null): WatchedContact[] {
  try {
    const parsed: unknown = saved && JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    const entries = new Map<string, WatchedContact>();
    for (const value of parsed) {
      if (
        typeof value?.id !== 'string' ||
        !value.id.startsWith('vessels.') ||
        typeof value.name !== 'string' ||
        !value.name.trim()
      )
        continue;
      entries.set(value.id, { id: value.id, name: value.name });
    }
    return [...entries.values()];
  } catch {
    return [];
  }
}

export function toggleWatchedContact(
  watched: WatchedContact[],
  entry: WatchedContact,
): WatchedContact[] {
  if (watched.some((contact) => contact.id === entry.id))
    return watched.filter((contact) => contact.id !== entry.id);
  return [...watched, { id: entry.id, name: entry.name }];
}
