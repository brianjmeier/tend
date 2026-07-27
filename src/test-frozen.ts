import { expect } from "bun:test"

/**
 * Asserts a value is present *and* frozen.
 *
 * `Object.isFrozen(undefined)` is `true` — the spec says a non-object is
 * trivially frozen — so `expect(Object.isFrozen(snapshot.contexts[0]?.issue))`
 * passes just as happily when there is no issue, no context, and no snapshot
 * worth speaking of. Every such assertion was written to check that production
 * freezes something; each one also quietly agreed that production need not
 * produce it at all. That is two claims in one line, one of them checked.
 *
 * So presence is asserted first, and separately, which is also what makes a
 * failure readable: "expected the value under test to be present" names the
 * thing that actually went wrong, where `expected true, got false` on a frozen
 * check would have sent the next reader hunting for a missing `Object.freeze`.
 *
 * Lives beside the source rather than in a test file because both suites use
 * it: `src/*.test.ts` directly, `ui/src/*.test.tsx` as `../../src/test-frozen`,
 * the same way the UI already reaches for `wire-vocabulary`.
 */
export const expectFrozen = (value: unknown): void => {
  expect(
    value === undefined || value === null
      ? "expected the value under test to be present, and it was absent"
      : "present",
  ).toBe("present")
  expect(Object.isFrozen(value)).toBe(true)
}
