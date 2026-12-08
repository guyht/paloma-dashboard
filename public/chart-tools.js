// Geographic state, independent of map projection, pointer input, or server state.
export function validPoint(point) {
  return !!point && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90 &&
    Number.isFinite(point.lon) && Math.abs(point.lon) <= 180;
}
export function createRuler() {
  return {
    on: false, a: null, b: null, replace: null,
    clear() { this.a = this.b = this.replace = null; },
    place(point, endpoint = this.replace || (!this.a ? 'a' : !this.b ? 'b' : null)) {
      if (!validPoint(point) || (endpoint !== 'a' && endpoint !== 'b')) return false;
      this[endpoint] = { lat: point.lat, lon: point.lon };
      this.replace = null;
      return true;
    }
  };
}
export function segmentHit(p, a, b) {
  const x = b.x - a.x, y = b.y - a.y, square = x*x + y*y;
  const t = square ? Math.max(0, Math.min(1, ((p.x-a.x)*x + (p.y-a.y)*y) / square)) : 0;
  return { x: a.x + t*x, y: a.y + t*y, distance: Math.hypot(p.x-a.x-t*x, p.y-a.y-t*y) };
}
