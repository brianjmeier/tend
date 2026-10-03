
export type WatchMoment = {
  readonly focused: boolean
  readonly sinceChangeMs: number | null
  readonly failures: number
  readonly lastRoundTripMs: number
}

export const BUSY_DELAY = 2000
export const SETTLED_DELAY = 5000
export const QUIET_DELAY = 15000
export const UNFOCUSED_DELAY = 30000
export const FAILURE_BACKOFF = 5000
export const MAXIMUM_DELAY = 60000
export const GIVE_UP_AFTER = 5

const rungOf = (moment: WatchMoment): number => {
  if (!moment.focused) return UNFOCUSED_DELAY
  if (moment.sinceChangeMs === null) return SETTLED_DELAY
  if (moment.sinceChangeMs < 30_000) return BUSY_DELAY
  if (moment.sinceChangeMs < 5 * 60_000) return SETTLED_DELAY
  return QUIET_DELAY
}

export const nextPollDelay = (moment: WatchMoment): number | null => {
  if (moment.failures >= GIVE_UP_AFTER) return null
  const delay = Math.max(rungOf(moment), moment.lastRoundTripMs * 4) + moment.failures * FAILURE_BACKOFF
  return Math.min(MAXIMUM_DELAY, delay)
}
