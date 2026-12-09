/**
 * Recorded history from the Signal K history provider.
 *
 * Two shapes turn up in the wild for the same endpoint, so the parser accepts
 * both rather than assuming the one this boat happens to run: an array of
 * [timestamp, value] pairs, and an object with a `values` array. Anything else
 * is rejected, not silently rendered as a flat line.
 */

export interface Series {
  path: string;
  points: Array<{ t: number; v: number | null }>;
}

export type HistoryResponse = {
  /** Multiple paths at once, keyed by path. */
  [path: string]: unknown;
};

/** Build the history query for a set of paths and a window. */
export function historyUrl(
  paths: string[],
  from: number,
  to: number,
  stepSeconds: number
): string {
  const start = new Date(from).toISOString();
  const end = new Date(to).toISOString();
  const query = new URLSearchParams({ from: start, to: end, step: String(stepSeconds) });
  return `/signalk/v2/api/history/values?${query.toString()}&paths=${paths.join(',')}`;
}

function point(raw: unknown): { t: number; v: number | null } | null {
  // [timestamp, value]
  if (Array.isArray(raw) && raw.length >= 2) {
    const t = typeof raw[0] === 'string' ? Date.parse(raw[0]) : Number(raw[0]);
    const v = typeof raw[1] === 'number' && Number.isFinite(raw[1]) ? (raw[1] as number) : null;
    return Number.isFinite(t) ? { t, v } : null;
  }
  // { timestamp, value }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const t = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : Number(o.timestamp);
    const v = typeof o.value === 'number' && Number.isFinite(o.value) ? (o.value as number) : null;
    return Number.isFinite(t) ? { t, v } : null;
  }
  return null;
}

/** Turn one path's payload into a series, or null when it is unrecognisable. */
export function parseSeries(path: string, payload: unknown): Series | null {
  const list =
    Array.isArray(payload) ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as { values?: unknown }).values)
      ? ((payload as { values: unknown[] }).values)
      : null;

  if (!list) return null;

  const points = list.map(point).filter((p): p is { t: number; v: number | null } => p !== null);
  if (!points.length) return null;
  points.sort((a, b) => a.t - b.t);
  return { path, points };
}

/**
 * Parse a whole response, keeping only the paths that made sense.
 *
 * Two shapes exist. A single path returns `{ values: [...], data: [[t, v], ...] }`.
 * Several paths return one table for all of them: `data: [[t, v1, v2], ...]` with
 * `values` naming each column. Reading the table as if it were a map of paths is
 * why a two-path chart drew an empty frame.
 */
export function parseHistory(body: unknown): Series[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];

  const envelope = body as { values?: unknown; data?: unknown };
  if (Array.isArray(envelope.data) && Array.isArray(envelope.values)) {
    const paths = (envelope.values as Array<{ path?: unknown }>).map((v) =>
      typeof v?.path === 'string' ? v.path : null
    );
    const rows = envelope.data as unknown[][];
    return paths
      .map((path, column) => {
        if (!path) return null;
        const points = rows
          .map((row) => {
            if (!Array.isArray(row)) return null;
            const t = typeof row[0] === 'string' ? Date.parse(row[0]) : Number(row[0]);
            const v = row[column + 1];
            if (!Number.isFinite(t) || typeof v !== 'number' || !Number.isFinite(v)) return null;
            return { t, v };
          })
          .filter((p): p is { t: number; v: number } => p !== null)
          .sort((a, b) => a.t - b.t);
        return points.length ? { path, points } : null;
      })
      .filter((s): s is Series => s !== null);
  }

  return Object.entries(body as HistoryResponse)
    .map(([path, payload]) => parseSeries(path, payload))
    .filter((s): s is Series => s !== null);
}

/** Line up two series on a shared time axis for the chart and the scrub. */
export function align(a: Series, b: Series): Array<{ t: number; a: number | null; b: number | null }> {
  const times = [...new Set([...a.points, ...b.points].map((p) => p.t))].sort((x, y) => x - y);
  const mapA = new Map(a.points.map((p) => [p.t, p.v]));
  const mapB = new Map(b.points.map((p) => [p.t, p.v]));
  return times.map((t) => ({ t, a: mapA.get(t) ?? null, b: mapB.get(t) ?? null }));
}
