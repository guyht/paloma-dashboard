function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

// Signal K draft and roller height are both referenced to the waterline.
export function depthDetails(keel: unknown, draft: unknown, roller: unknown) {
  if (typeof keel !== 'number' || !Number.isFinite(keel)) return;
  const immersion =
    draft && typeof draft === 'object' && 'current' in draft
      ? draft.current
      : draft && typeof draft === 'object' && 'maximum' in draft
        ? draft.maximum
        : draft;
  if (!positive(immersion)) return;
  const depth = keel + immersion;
  if (depth <= 0) return;
  const height = depth < 20 && positive(roller) ? depth + roller : undefined;
  return {
    depth,
    rode:
      height === undefined
        ? undefined
        : [4, 5].map((ratio) => ({ ratio, metres: Math.ceil(height * ratio - 1e-9) })),
  };
}
