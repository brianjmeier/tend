import type { BoardAim } from "../../../kit/src/desk"
import type { BoardFocus } from "../../../kit/src/view"

export type AimedCanvas = { readonly initialBoardId?: string; readonly focus?: BoardFocus }

export const aimedCanvasOf = (aim: BoardAim | null): AimedCanvas => {
  if (aim === null) return {}
  if (aim.shape === null) return { initialBoardId: aim.board }
  return { initialBoardId: aim.board, focus: { shape: aim.shape, element: aim.selector === null ? null : { selector: aim.selector }, nonce: aim.nonce } }
}
