
export const DOUBLE_TAP_MS = 300
export const DOUBLE_TAP_SLOP_PX = 24

export type Tap = { readonly at: { readonly x: number; readonly y: number }; readonly time: number }

export const isDoubleTap = (previous: Tap | undefined, tap: Tap): boolean =>
  previous !== undefined &&
  tap.time - previous.time >= 0 &&
  tap.time - previous.time <= DOUBLE_TAP_MS &&
  Math.hypot(tap.at.x - previous.at.x, tap.at.y - previous.at.y) <= DOUBLE_TAP_SLOP_PX
