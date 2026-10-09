
import { useEffect, useRef, useState } from "react"

import type { BoardShape } from "../../../boards/src/board-geometry"
import type { BoardFocus } from "../../../kit/src/index"
import type { Camera, DiagramTimers } from "./BoardCanvas"
import { withGroups } from "./groups"
import { elementBoxIn, type HtmlElementBox, type HtmlFrame } from "./HtmlShape"
import type { FrameRequest } from "./live-edit"

export const FOCUS_MARK_MS = 1600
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
  steerCamera,
  frames,
  prefersReducedMotion,
  timers,
}: {
  readonly focus: BoardFocus | undefined
  readonly boardId: string | undefined
  readonly board: object | undefined
  readonly shapes: readonly BoardShape[]
  readonly boxOf: (ids: readonly string[]) => HtmlElementBox | undefined
  readonly pages: ReadonlyMap<string, HtmlFrame>
  readonly pagesLoaded: number
  readonly frame: (box: HtmlElementBox, page: boolean) => Camera
  readonly heldCamera: () => Camera
  readonly settleCamera: (camera: Camera) => void
  readonly steerCamera: (camera: Camera) => void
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
      const camera = { x: between(from.x, goal.x, t), y: between(from.y, goal.y, t), scale: between(from.scale, goal.scale, t) }
      const last = step >= FOCUS_GLIDE_FRAMES
      if (last) settleCamera(camera)
      else steerCamera(camera)
      glide.current = last ? undefined : frames(next)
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
    const box = target === undefined ? undefined : boxOf(page === undefined ? withGroups(shapes, [target.id]) : [target.id])
    const found = page === undefined || box === undefined ? undefined : elementBoxIn(box, page.frame, page.selector)
    if (box !== undefined && page !== undefined && found === undefined && page.frame?.measures(page.selector) === false) return
    focusedNonce.current = focus.nonce
    if (box === undefined) return
    const framed = found ?? box
    glideTo(frame(framed, target?.kind === "html" && found === undefined))
    setMark({ box: framed, isElement: found !== undefined, nonce: focus.nonce })
  }, [focus?.nonce, boardId, board, pagesLoaded])
  const markNonce = mark?.nonce
  useEffect(() => {
    if (markNonce === undefined) return
    return timers.schedule(() => setMark(undefined), FOCUS_MARK_MS)
  }, [markNonce])

  return { mark, stopGlide }
}
