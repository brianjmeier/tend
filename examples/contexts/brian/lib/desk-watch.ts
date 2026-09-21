/**
 * How often the desk asks git about a Worker's tree (`filesStatus`). Tend
 * watches no filesystem, so the desk polls — and every poll is one action
 * over the wire and one `git status` on the Worker's machine, which for a
 * devbox Worker means the relay and a monorepo's index. Browser-safe, pure:
 * the hook in worker-desk.tsx reads the delay here and owns the timer.
 */

export type WatchMoment = {
  /** Whether the tab is visible and the window focused. A hidden desk is
   *  not looked at, and the hook stops the timer outright; this says how
   *  eager to be when it is. */
  readonly focused: boolean
  /** Milliseconds since the last answer that CHANGED something, or null
   *  when no answer has landed yet. */
  readonly sinceChangeMs: number | null
  /** How many polls in a row have failed (the action refused, git timed
   *  out); zero after any answer lands. */
  readonly failures: number
  /** How long the last answer took to come back. */
  readonly lastRoundTripMs: number
}

/** The rungs: a tree that just moved is asked again soon, a quiet one
 *  less and less often, a refusing daemon left alone longer each time. */
export const BUSY_DELAY = 2000
export const SETTLED_DELAY = 5000
export const QUIET_DELAY = 15000
export const UNFOCUSED_DELAY = 30000
export const FAILURE_BACKOFF = 5000
export const MAXIMUM_DELAY = 60000
/** After this many refusals in a row the desk stops asking until the
 *  window is next looked at: a daemon without the action would otherwise
 *  be asked forever. */
export const GIVE_UP_AFTER = 5

/**
 * The delay before the next poll, in milliseconds — or null: stop asking.
 *
 * A tree that moved in the last half minute is likely to move again — an
 * agent mid-rebase, a person mid-commit — so it is asked every two seconds;
 * one quiet for a while is asked every five, and after five minutes of
 * nothing every fifteen. A visible window nobody is focused on is asked
 * half a minute apart: a change made in a terminal beside it lands on the
 * next look anyway, because coming back into focus asks at once. A refusal
 * backs off five seconds per failure in a row, so a daemon that is already
 * refusing is not asked faster than it can say no. Never past a minute,
 * and a slow round trip stretches whatever the rung says — a devbox's git
 * over the relay is not asked faster than it answers.
 */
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
