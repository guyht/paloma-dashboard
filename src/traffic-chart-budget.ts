import { relativeMotion, type Point, type Target, type TrafficContact } from './traffic';

const chartContactBudget = 60;

export function chooseTrafficChartTargets(
  targets: Target[],
  contactsById: ReadonlyMap<string, TrafficContact>,
  reference?: Point,
  selectedId?: string,
) {
  if (targets.length <= chartContactBudget) return targets;
  const priority: Target[] = [];
  const others: { target: Target; range: number }[] = [];
  for (const target of targets) {
    const contact = contactsById.get(target.id);
    if (
      contact?.assessment === 'danger' ||
      contact?.assessment === 'caution' ||
      target.id === selectedId
    ) {
      priority.push(target);
      continue;
    }
    const range =
      contact?.metrics?.range ??
      (reference ? relativeMotion(reference, target.position).range : Infinity);
    others.push({ target, range });
  }
  const remaining = Math.max(0, chartContactBudget - priority.length);
  others.sort(
    (a, b) => a.range - b.range || a.target.id.localeCompare(b.target.id),
  );
  return [
    ...priority,
    ...others.slice(0, remaining).map((entry) => entry.target),
  ];
}
