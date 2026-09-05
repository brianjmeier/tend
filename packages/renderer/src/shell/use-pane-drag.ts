/**
 * Carrying a row or a tab to a pane (h2): nothing is a drag until the
 * pointer has moved past the slop; then a ghost rides the pointer, the
 * pane under it says where the thing would land (edge = split, strip =
 * tab), and letting go commits. The window hears the moves — the pointer
 * leaves whatever it went down on at once. Esc lets go without taking.
 * Geometry is measured off the DOM by data attributes; the decision is
 * `drag-target.ts`.
 */

import { useEffect, useRef, useState } from "react"

import type { LifeState } from "../../../kit/src/index"
import { droppedOutsideViewport, TAB_DRAG_SLOP_PX } from "../boards/own-window"
import {
  dropTargetAt,
  sameDropTarget,
  type DropTarget,
  type PaneGeometry,
  type Rect,
} from "./drag-target"

export type DragGhost = {
  readonly tabId: string
  readonly label: string
  readonly state?: LifeState
  readonly x: number
  readonly y: number
}

export type DragDrop = {
  readonly tabId: string
  readonly target: DropTarget | null
  /** Let go past the window's edge: a window of its own, at this point. */
  readonly outside: { readonly x: number; readonly y: number } | null
}

const rectOf = (element: Element): Rect => {
  const box = element.getBoundingClientRect()
  return { left: box.left, top: box.top, width: box.width, height: box.height }
}

const pathOf = (value: string | undefined): readonly number[] | null => {
  if (value === undefined) return null
  if (value === "") return []
  const path = value.split(".").map(Number)
  return path.every((part) => Number.isInteger(part) && part >= 0) ? path : null
}

/** Every pane on screen, read off the tree's own markup. */
export const measurePanes = (root: ParentNode): readonly PaneGeometry[] =>
  [...root.querySelectorAll<HTMLElement>("[data-pane-path]")].flatMap((pane) => {
    const path = pathOf(pane.dataset.panePath)
    if (path === null) return []
    const strip = pane.querySelector<HTMLElement>("[data-pane-strip]")
    const tabs = [...(strip?.querySelectorAll<HTMLElement>("[data-tab-id]") ?? [])].map((tab) => ({
      id: tab.dataset.tabId ?? "",
      rect: rectOf(tab),
    }))
    return [
      {
        path,
        rect: rectOf(pane),
        strip: strip === null ? { left: 0, top: 0, width: 0, height: 0 } : rectOf(strip),
        tabs,
        tabIds: tabs.map((tab) => tab.id),
      },
    ]
  })

export const usePaneDrag = (
  root: { readonly current: HTMLElement | null },
  onDrop: (drop: DragDrop) => void,
) => {
  const candidate = useRef<{
    readonly pointerId: number
    readonly tabId: string
    readonly label: string
    readonly state?: LifeState
    readonly startX: number
    readonly startY: number
    dragging: boolean
  } | null>(null)
  const [ghost, setGhost] = useState<DragGhost | null>(null)
  const [target, setTarget] = useState<DropTarget | null>(null)
  const targetRef = useRef<DropTarget | null>(null)
  const onDropRef = useRef(onDrop)
  onDropRef.current = onDrop
  /* The click that follows a drop must not open the row it came from. */
  const justDropped = useRef(false)

  useEffect(() => {
    const clear = () => {
      candidate.current = null
      targetRef.current = null
      setGhost(null)
      setTarget(null)
    }
    const move = (event: PointerEvent) => {
      const held = candidate.current
      if (held === null || event.pointerId !== held.pointerId) return
      if (!held.dragging) {
        if (Math.hypot(event.clientX - held.startX, event.clientY - held.startY) < TAB_DRAG_SLOP_PX) return
        held.dragging = true
      }
      event.preventDefault()
      setGhost({
        tabId: held.tabId,
        label: held.label,
        ...(held.state === undefined ? {} : { state: held.state }),
        x: event.clientX,
        y: event.clientY,
      })
      const panes = root.current === null ? [] : measurePanes(root.current)
      const next = dropTargetAt({ x: event.clientX, y: event.clientY }, panes, held.tabId)
      if (!sameDropTarget(targetRef.current, next)) {
        targetRef.current = next
        setTarget(next)
      }
    }
    const finish = (event: PointerEvent) => {
      const held = candidate.current
      if (held === null || event.pointerId !== held.pointerId) return
      const landed = targetRef.current
      const dragging = held.dragging
      clear()
      if (!dragging) return
      justDropped.current = true
      window.setTimeout(() => {
        justDropped.current = false
      }, 0)
      const outside = droppedOutsideViewport(
        { x: event.clientX, y: event.clientY },
        { width: window.innerWidth, height: window.innerHeight },
      )
      onDropRef.current({
        tabId: held.tabId,
        target: landed,
        outside: outside ? { x: event.screenX, y: event.screenY } : null,
      })
    }
    const cancel = (event: PointerEvent) => {
      if (candidate.current?.pointerId === event.pointerId) clear()
    }
    const keyCancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && candidate.current?.dragging === true) {
        event.preventDefault()
        clear()
      }
    }
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", cancel)
    window.addEventListener("blur", clear)
    window.addEventListener("keydown", keyCancel)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", cancel)
      window.removeEventListener("blur", clear)
      window.removeEventListener("keydown", keyCancel)
    }
  }, [root])

  /** The pointerdown a row or tab hands over. */
  const begin = (
    event: { readonly button: number; readonly pointerId: number; readonly clientX: number; readonly clientY: number; preventDefault: () => void },
    tab: { readonly tabId: string; readonly label: string; readonly state?: LifeState },
  ) => {
    if (event.button !== 0 || candidate.current !== null) return
    /* Cancelling the pointerdown keeps a text selection from growing under
       the carry. */
    event.preventDefault()
    candidate.current = {
      pointerId: event.pointerId,
      tabId: tab.tabId,
      label: tab.label,
      ...(tab.state === undefined ? {} : { state: tab.state }),
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
    }
  }

  /** Whether a click just now is the tail of a drop, and must not open. */
  const consumedClick = () => justDropped.current

  return { begin, ghost, target, consumedClick }
}
