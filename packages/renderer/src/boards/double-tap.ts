/**
 * A finger's double-tap, as pure logic (BD-53): two still taps close in
 * time and place. The canvas keeps the last tap and asks whether the
 * next one completes a pair; the device constants are named here so a
 * test and the sheet read the same numbers.
 */

/** Two taps at most this far apart in time are a pair. */
export const DOUBLE_TAP_MS = 300
/** Two taps at most this far apart on screen are a pair — a fingertip's
 *  own wander, in CSS px. */
export const DOUBLE_TAP_SLOP_PX = 24

export type Tap = { readonly at: { readonly x: number; readonly y: number }; readonly time: number }

/** Whether `tap` completes a double-tap with `previous`. */
export const isDoubleTap = (previous: Tap | undefined, tap: Tap): boolean =>
  previous !== undefined &&
  tap.time - previous.time >= 0 &&
  tap.time - previous.time <= DOUBLE_TAP_MS &&
  Math.hypot(tap.at.x - previous.at.x, tap.at.y - previous.at.y) <= DOUBLE_TAP_SLOP_PX
