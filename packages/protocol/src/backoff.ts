/**
 * Delay policies as pure arithmetic, shared by the daemon's schedules, the
 * SSH master's redial, the renderer's reconnect ladders and the phone
 * launcher (whose plain-JS copy of `REOPEN_LADDER_MS` is pinned to this one
 * by a twin test). Imports nothing.
 */

/** `base·factorⁿ`, never past `capMs`; the exponent is clamped so a very
 *  long outage cannot overflow into Infinity. */
export const cappedExponentialDelay = (
  attempt: number,
  baseMs: number,
  factor: number,
  capMs: number,
): number => Math.min(baseMs * factor ** Math.min(Math.max(0, attempt), 1_023), capMs)

/** The launcher's and the page client's short climb before they keep
 *  trying at the quiet cap. */
export const REOPEN_LADDER_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000, 16_000]

/** The rung's delay; a rung past the end holds at the last one. */
export const ladderDelay = (ladder: readonly number[], rung: number): number =>
  ladder[Math.min(Math.max(0, rung), ladder.length - 1)] ?? 0
