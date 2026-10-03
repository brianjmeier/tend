
export type DividerOrientation = "row" | "column"

export const STACK_BELOW_PX = 900

export const DRAWN_SHEET_SHARE = 1.55 / 2.55

export const EQUAL_SHEET_SHARE = 0.6

export const DIVIDER_PX = 8

export const CHAT_MIN_PX = 280

export const SHEET_MIN_PX = 320

export const orientationOf = (paneWidth: number): DividerOrientation =>
  paneWidth < STACK_BELOW_PX ? "column" : "row"

export const clampShare = (share: number, across: number): number => {
  if (share === 1) return 1
  const held = Number.isFinite(share) ? share : DRAWN_SHEET_SHARE
  if (!Number.isFinite(across) || across <= 0) return Math.min(1, Math.max(0, held))
  const most = Math.max(0, (across - CHAT_MIN_PX) / across)
  const least = Math.min(most, SHEET_MIN_PX / across)
  return Math.min(most, Math.max(least, held))
}

export const draggedShare = (startShare: number, deltaPx: number, across: number): number => {
  if (!Number.isFinite(across) || across <= 0) return startShare
  const next = startShare + deltaPx / across
  return next >= 1 - Math.min(64, across * 0.1) / across ? 1 : clampShare(next, across)
}

export const splitPx = (share: number, across: number): { readonly sheet: number; readonly chat: number } => {
  const held = clampShare(share, across)
  const sheet = Math.round(held * across)
  return { sheet, chat: Math.max(0, across - sheet) }
}
