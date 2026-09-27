/** A status or pending-ask transition needs its own identity even when two
 * transitions arrive inside one clock millisecond or the clock moves back. */
export const activityStampAfter = (previous: string | undefined, now: number): string => {
  const last = previous === undefined ? -Infinity : Date.parse(previous)
  return new Date(Math.max(now, last + 1)).toISOString()
}
