import { expect, test } from "bun:test"

import { BUSY_DELAY, FAILURE_BACKOFF, GIVE_UP_AFTER, MAXIMUM_DELAY, QUIET_DELAY, SETTLED_DELAY, UNFOCUSED_DELAY, nextPollDelay } from "./desk-watch"

const at = (over: Partial<Parameters<typeof nextPollDelay>[0]> = {}) => nextPollDelay({ focused: true, sinceChangeMs: null, failures: 0, lastRoundTripMs: 50, ...over })

test("a tree that just moved is asked soon, a quiet one less and less often, an unfocused window half a minute apart", () => {
  expect(at()).toBe(SETTLED_DELAY)
  expect(at({ sinceChangeMs: 1_000 })).toBe(BUSY_DELAY)
  expect(at({ sinceChangeMs: 60_000 })).toBe(SETTLED_DELAY)
  expect(at({ sinceChangeMs: 10 * 60_000 })).toBe(QUIET_DELAY)
  expect(at({ focused: false, sinceChangeMs: 1_000 })).toBe(UNFOCUSED_DELAY)
})

test("refusals back off per failure and then stop, a slow round trip stretches the rung, and nothing waits past a minute", () => {
  expect(at({ failures: 2 })).toBe(SETTLED_DELAY + 2 * FAILURE_BACKOFF)
  expect(at({ failures: GIVE_UP_AFTER - 1 })).toBe(SETTLED_DELAY + (GIVE_UP_AFTER - 1) * FAILURE_BACKOFF)
  expect(at({ failures: GIVE_UP_AFTER })).toBeNull()
  expect(at({ sinceChangeMs: 1_000, lastRoundTripMs: 1_500 })).toBe(6_000)
  expect(at({ focused: false, lastRoundTripMs: 30_000 })).toBe(MAXIMUM_DELAY)
})
