/**
 * The divider between the sheet and the chat (h4): a draggable edge in the
 * same pane. Its orientation is a CONTAINER rule on the pane — under 900px
 * of pane width it goes horizontal, sheet above, chat below — and its
 * place is the sheet's SHARE of the pane's length along that axis, so one
 * number serves both ways. Dragging to the edge hides chat completely. Double-click = sheet 60 / chat 40.
 * Pure: pixels in, shares out; the component only reads the pane.
 */

export type DividerOrientation = "row" | "column"

/** Under this pane width the divider goes horizontal (h4). */
export const STACK_BELOW_PX = 900

/** The drawn split: `grid-template-columns: 1.55fr 8px 1fr` (gen_board.py). */
export const DRAWN_SHEET_SHARE = 1.55 / 2.55

/** Double-click: sheet 60 / chat 40 (h4). */
export const EQUAL_SHEET_SHARE = 0.6

/** The divider's thickness, px (drawn 8). */
export const DIVIDER_PX = 8

/** The narrowest visible chat column before an edge drag hides it. */
export const CHAT_MIN_PX = 280

/** The sheet keeps at least this much of the pane. */
export const SHEET_MIN_PX = 320

export const orientationOf = (paneWidth: number): DividerOrientation =>
  paneWidth < STACK_BELOW_PX ? "column" : "row"

/** The share the sheet may hold of `across` px (the pane's length along the
 *  divider's axis, the divider's own thickness excluded): the chat keeps
 *  CHAT_MIN unless explicitly hidden (share = 1), the sheet SHEET_MIN;
 *  too little room for both and the chat
 *  wins its minimum. */
export const clampShare = (share: number, across: number): number => {
  if (share === 1) return 1
  const held = Number.isFinite(share) ? share : DRAWN_SHEET_SHARE
  if (!Number.isFinite(across) || across <= 0) return Math.min(1, Math.max(0, held))
  const most = Math.max(0, (across - CHAT_MIN_PX) / across)
  const least = Math.min(most, SHEET_MIN_PX / across)
  return Math.min(most, Math.max(least, held))
}

/** The share after the pointer moved `deltaPx` along the axis from where
 *  the drag began at `startShare`. */
export const draggedShare = (startShare: number, deltaPx: number, across: number): number => {
  if (!Number.isFinite(across) || across <= 0) return startShare
  const next = startShare + deltaPx / across
  return next >= 1 - Math.min(64, across * 0.1) / across ? 1 : clampShare(next, across)
}

/** The sheet's and the chat's px for a share of `across`. */
export const splitPx = (share: number, across: number): { readonly sheet: number; readonly chat: number } => {
  const held = clampShare(share, across)
  const sheet = Math.round(held * across)
  return { sheet, chat: Math.max(0, across - sheet) }
}
