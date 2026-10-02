/**
 * A shape the host points at: the camera glides there — or jumps, where the
 * screen asks for less motion — and the shape, or the element inside its
 * page, wears a mark for a moment. A shape in a group brings its group: the
 * whole group is framed and marked. Applied once per nonce; a shape the board
 * does not hold is nothing. An element waits for its page's document, then
 * is scrolled into the page's box and framed itself.
 */

import { useEffect, useRef, useState } from "react"

import type { BoardShape } from "../../../boards/src/board-geometry"
import type { BoardFocus } from "../../../kit/src/index"
import type { Camera, DiagramTimers } from "./BoardCanvas"
import { withGroups } from "./groups"
import { elementBoxIn, type HtmlElementBox, type HtmlFrame } from "./HtmlShape"
import type { FrameRequest } from "./live-edit"

/** How long a focused shape wears its mark. */
export const FOCUS_MARK_MS = 1600
/** The frames a focus glides over to its shape, where motion is welcome. */
export const FOCUS_GLIDE_FRAMES = 12

export type FocusMark = { readonly box: HtmlElementBox; readonly isElement: boolean; readonly nonce: number }

export const useBoardFocus = ({
  focus,
  boardId,
  board,
  shapes,
  boxOf,
  pages,
  pagesLoaded,
  frame,
  heldCamera,
  settleCamera,
  frames,
  prefersReducedMotion,
  timers,
}: {
  readonly focus: BoardFocus | undefined
  readonly boardId: string | undefined
  /** The board as stored: a focus asked for before it arrives waits for it. */
  readonly board: object | undefined
  readonly shapes: readonly BoardShape[]
  readonly boxOf: (ids: readonly string[]) => HtmlElementBox | undefined
  readonly pages: ReadonlyMap<string, HtmlFrame>
  /** Bumped as each page's document loads. */
  readonly pagesLoaded: number
  /** The camera that frames a box on the sheet. */
  readonly frame: (box: HtmlElementBox) => Camera
  readonly heldCamera: () => Camera
  readonly settleCamera: (camera: Camera) => void
  readonly frames: FrameRequest
  readonly prefersReducedMotion: () => boolean
  readonly timers: DiagramTimers
}): { readonly mark: FocusMark | undefined; readonly stopGlide: () => void } => {
  const glide = useRef<(() => void) | undefined>(undefined)
  const stopGlide = () => {
    glide.current?.()
    glide.current = undefined
  }
  const glideTo = (goal: Camera) => {
    stopGlide()
    if (prefersReducedMotion()) {
      settleCamera(goal)
      return
    }
    const from = heldCamera()
    const between = (a: number, b: number, t: number) => a + (b - a) * t
    let step = 0
    const next = () => {
      step += 1
      const t = 1 - Math.pow(1 - step / FOCUS_GLIDE_FRAMES, 3)
      settleCamera({ x: between(from.x, goal.x, t), y: between(from.y, goal.y, t), scale: between(from.scale, goal.scale, t) })
      glide.current = step < FOCUS_GLIDE_FRAMES ? frames(next) : undefined
    }
    glide.current = frames(next)
  }

  const focusedNonce = useRef(-1)
  const [mark, setMark] = useState<FocusMark>()
  useEffect(() => () => {
    stopGlide()
    setMark(undefined)
  }, [boardId])
  useEffect(() => {
    if (focus === undefined || focusedNonce.current === focus.nonce || boardId === undefined || board === undefined) return
    const target = shapes.find((shape) => shape.id === focus.shape)
    const page = target?.kind === "html" && focus.element !== null ? { frame: pages.get(target.id), selector: focus.element.selector } : undefined
    if (page !== undefined && page.frame === undefined) return
    focusedNonce.current = focus.nonce
    const box = target === undefined ? undefined : boxOf(page === undefined ? withGroups(shapes, [target.id]) : [target.id])
    if (box === undefined) return
    page?.frame?.reveal(page.selector)
    const found = page === undefined ? undefined : elementBoxIn(box, page.frame, page.selector)
    const framed = found ?? box
    glideTo(frame(framed))
    setMark({ box: framed, isElement: found !== undefined, nonce: focus.nonce })
    // The request is the host's, applied once by its nonce, once its board
    // (and, for an element, its page) is here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce, boardId, board, pagesLoaded])
  const markNonce = mark?.nonce
  useEffect(() => {
    if (markNonce === undefined) return
    return timers.schedule(() => setMark(undefined), FOCUS_MARK_MS)
    // The injected timers are fixed for the canvas's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markNonce])

  return { mark, stopGlide }
}
