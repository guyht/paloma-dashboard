export function anchorScope(rode: number | undefined, depth: number | undefined, gpsAllowance?: number) {
  if (rode === undefined || depth === undefined || !Number.isFinite(rode) || !Number.isFinite(depth)
    || depth <= 0 || rode < depth) return;
  const scope = rode / depth;
  const reach = rode * Math.sqrt(1 - (depth / rode) ** 2);
  const radius = gpsAllowance !== undefined && Number.isFinite(gpsAllowance) && gpsAllowance >= 0
    ? Math.ceil(reach * 1.1 + gpsAllowance)
    : undefined;
  return Number.isFinite(scope) ? { scope, reach, radius: Number.isFinite(radius) ? radius : undefined } : undefined;
}
