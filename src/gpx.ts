import type { Point } from './traffic';

export function downloadGpx(blob: Blob, filename: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const ns = 'http://www.topografix.com/GPX/1/1';

function gpxDocument() {
  const doc = document.implementation.createDocument(ns, 'gpx');
  doc.documentElement.setAttribute('version', '1.1');
  doc.documentElement.setAttribute('creator', 'Paloma Helm');
  return doc;
}

function appendText(parent: Element, tag: string, text: string) {
  const node = parent.ownerDocument.createElementNS(ns, tag);
  node.textContent = text;
  parent.appendChild(node);
}

function appendPoint(parent: Element, tag: 'wpt' | 'rtept', position: Point) {
  const node = parent.ownerDocument.createElementNS(ns, tag);
  node.setAttribute('lat', String(position[1]));
  node.setAttribute('lon', String(position[0]));
  parent.appendChild(node);
  return node;
}

function saveDocument(doc: XMLDocument, name: string, fallback: string) {
  const blob = new Blob([new XMLSerializer().serializeToString(doc)], {
    type: 'application/gpx+xml',
  });
  const filename = name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || fallback;
  downloadGpx(blob, filename + '.gpx');
}

export function exportWaypoint(name: string, notes: string, position: Point) {
  const doc = gpxDocument();
  const mark = appendPoint(doc.documentElement, 'wpt', position);
  appendText(mark, 'name', name);
  appendText(mark, 'desc', notes);
  saveDocument(doc, name, 'waypoint');
}

export function exportRoute(name: string, stops: { position: Point; name: string }[]) {
  const doc = gpxDocument();
  const route = doc.createElementNS(ns, 'rte');
  doc.documentElement.appendChild(route);
  appendText(route, 'name', name);
  for (const stop of stops)
    appendText(appendPoint(route, 'rtept', stop.position), 'name', stop.name);
  saveDocument(doc, name, 'route');
}
