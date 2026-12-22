interface ScreenPoint {
  x: number;
  y: number;
}

export interface ChartCluster<Id extends string> {
  members: Id[];
  center: ScreenPoint;
}

export function groupOverlappingTraffic<Id extends string>(
  candidates: { id: Id; point: ScreenPoint }[],
): ChartCluster<Id>[] {
  const groups: ChartCluster<Id>[] = [];
  const ordered = [...candidates].sort((a, b) => a.id.localeCompare(b.id));
  for (const { id, point } of ordered) {
    const group = groups.find(({ center }) => Math.hypot(point.x - center.x, point.y - center.y) < 28);
    if (!group) {
      groups.push({ members: [id], center: { ...point } });
      continue;
    }
    const size = group.members.length;
    group.center.x = (group.center.x * size + point.x) / (size + 1);
    group.center.y = (group.center.y * size + point.y) / (size + 1);
    group.members.push(id);
  }
  return groups.filter(group => group.members.length > 1);
}

export function placeTrafficCluster(
  center: ScreenPoint,
  protectedPoints: ScreenPoint[],
  width: number,
  height: number,
): ScreenPoint {
  const offsets = [[0, 0], [-40, 0], [40, 0], [0, -40], [0, 40],
    [-36, -36], [36, -36], [-36, 36], [36, 36]];
  for (const [dx, dy] of offsets) {
    const point = { x: center.x + dx, y: center.y + dy };
    if (point.x < 22 || point.x > width - 22 || point.y < 22 || point.y > height - 22) continue;
    if (protectedPoints.every(other => Math.hypot(point.x - other.x, point.y - other.y) >= 38))
      return point;
  }
  return center;
}
