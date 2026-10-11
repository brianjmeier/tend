
import { useEffect, useRef, useState } from "react"

import type { BoardShape } from "../../../boards/src/board-geometry"
import type { BoardFocus } from "../../../kit/src/index"
import type { Camera, DiagramTimers } from "./BoardCanvas"
import { withGroups } from "./groups"
import { elementBoxIn, type HtmlElementBox, type HtmlFrame } from "./HtmlShape"
import type { FrameRequest } from "./live-edit"

export const FOCUS_MARK_MS = 1600
export const FOCUS_GLIDE_FRAMES = 12
export const READABLE_SCALE = 0.8
const GROW_MARGIN_PX = 80
const GROW_WAIT_MS = 400
const REVEAL_PAD_MIN = 32
const REVEAL_PAD_SHARE = 0.15

export const paddedBox = (box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } => {
  const pad = Math.max(REVEAL_PAD_MIN, Math.min(box.w, box.h) * REVEAL_PAD_SHARE)
  return { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 }
}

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
  needsRoom,
  viewportWidth,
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
  readonly needsRoom: ((px: number) => void) | undefined
  readonly viewportWidth: number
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
  const askedNonce = useRef(-1)
  const waitedNonce = useRef(-1)
  const waiting = useRef<(() => void) | undefined>(undefined)
  const [waitTick, setWaitTick] = useState(0)
  const [mark, setMark] = useState<FocusMark>()
  useEffect(() => () => {
    stopGlide()
    waiting.current?.()
    waiting.current = undefined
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
    if (box === undefined) {
      focusedNonce.current = focus.nonce
      return
    }
    const framed = found ?? box
    const camera = frame(framed, target?.kind === "html" && found === undefined)
    if (needsRoom === undefined || camera.scale >= READABLE_SCALE || waitedNonce.current === focus.nonce) {
      waiting.current?.()
      waiting.current = undefined
      focusedNonce.current = focus.nonce
      glideTo(camera)
      setMark({ box: framed, isElement: found !== undefined, nonce: focus.nonce })
      return
    }
    if (askedNonce.current === focus.nonce) return
    askedNonce.current = focus.nonce
    needsRoom(Math.ceil(paddedBox(framed).w * READABLE_SCALE + GROW_MARGIN_PX))
    waiting.current?.()
    waiting.current = timers.schedule(() => {
      waiting.current = undefined
      waitedNonce.current = focus.nonce
      setWaitTick((tick) => tick + 1)
    }, GROW_WAIT_MS)
  }, [focus?.nonce, boardId, board, pagesLoaded, viewportWidth, waitTick])
  const markNonce = mark?.nonce
  useEffect(() => {
    if (markNonce === undefined) return
    return timers.schedule(() => setMark(undefined), FOCUS_MARK_MS)
  }, [markNonce])

  return { mark, stopGlide }
}
