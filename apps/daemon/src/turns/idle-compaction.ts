const MIN_TOKENS = 200_000;

const LEAD_MS = 2 * 60_000;

export const idleCompactionAt = (
  until: number,
  context: number,
  now: number,
): number | null => {
  if (context < MIN_TOKENS || now >= until) return null;
  return Math.max(now, until - LEAD_MS);
};
