export const activityStampAfter = (previous: string | undefined, now: number): string => {
  const last = previous === undefined ? -Infinity : Date.parse(previous)
  return new Date(Math.max(now, last + 1)).toISOString()
}
