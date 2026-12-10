import type { Point } from './traffic';

export function downloadGpx(blob: Blob, filename: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function exportWaypoint(name: string, notes: string, position: Point) {
  const ns = 'http://www.topografix.com/GPX/1/1';
  const doc = document.implementation.createDocument(ns, 'gpx');
  doc.documentElement.setAttribute('version', '1.1');
  doc.documentElement.setAttribute('creator', 'Paloma Helm');
  const mark = doc.createElementNS(ns, 'wpt');
  mark.setAttribute('lat', String(position[1]));
  mark.setAttribute('lon', String(position[0]));
  for (const [tag, text] of [
    ['name', name],
    ['desc', notes],
  ]) {
    const node = doc.createElementNS(ns, tag);
    node.textContent = text;
    mark.appendChild(node);
  }
  doc.documentElement.appendChild(mark);
  const blob = new Blob([new XMLSerializer().serializeToString(doc)], {
    type: 'application/gpx+xml',
  });
  downloadGpx(
    blob,
    (name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'waypoint') + '.gpx',
  );
}
