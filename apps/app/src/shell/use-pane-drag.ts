import { useEffect, useRef, useState } from "react"

import type { Subject } from "../../../../packages/protocol/src/index"
import { dropTargetAt, DRAG_SLOP_PX, droppedOutside, sameDropTarget, type DropTarget, type PaneGeometry, type Point, type Rect } from "./drag-target"
import type { PaneId } from "./layout"

export type Dragged = { readonly tab: Subject; readonly key: string; readonly label: string; readonly from: PaneId | null }

export type DragDrop = { readonly dragged: Dragged; readonly target: DropTarget | null; readonly outside: boolean }

export type Ghost = { readonly label: string; readonly kind: Subject["kind"]; readonly at: Point }

type Candidate = { readonly pointer: number; readonly dragged: Dragged; readonly start: Point; readonly holder: Element; dragging: boolean }

const rectOf = (element: Element): Rect => {
  const box = element.getBoundingClientRect()
  return { left: box.left, top: box.top, width: box.width, height: box.height }
}

const NO_RECT: Rect = { left: 0, top: 0, width: 0, height: 0 }

export const measurePanes = (root: ParentNode): readonly PaneGeometry[] =>
  [...root.querySelectorAll<HTMLElement>("[data-pane]")].map((pane) => {
    const strip = pane.querySelector<HTMLElement>("[data-pane-strip]")
    const tabs = [...(strip?.querySelectorAll<HTMLElement>("[data-tab-id]") ?? [])].map((tab) => ({ key: tab.dataset.tabId ?? "", rect: rectOf(tab) }))
    return { pane: Number(pane.dataset.pane), rect: rectOf(pane), strip: strip === null ? NO_RECT : rectOf(strip), tabs }
  })

export type PaneDrag = {
  readonly begin: (event: { readonly button: number; readonly pointerId: number; readonly pointerType: string; readonly clientX: number; readonly clientY: number }, dragged: Dragged, holder: Element) => void
  readonly ghost: Ghost | null
  readonly target: DropTarget | null
  readonly swallowsClick: () => boolean
}

export const usePaneDrag = (root: { readonly current: HTMLElement | null }, onDrop: (drop: DragDrop) => void): PaneDrag => {
  const candidate = useRef<Candidate | null>(null)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [target, setTarget] = useState<DropTarget | null>(null)
  const targetRef = useRef<DropTarget | null>(null)
  const dropRef = useRef(onDrop)
  dropRef.current = onDrop
  const dropped = useRef(false)

  useEffect(() => {
    const clear = () => {
      const held = candidate.current
      if (held !== null && held.holder.hasPointerCapture(held.pointer)) held.holder.releasePointerCapture(held.pointer)
      candidate.current = null
      targetRef.current = null
      setGhost(null)
      setTarget(null)
    }
    const move = (event: PointerEvent) => {
      const held = candidate.current
      if (held === null || event.pointerId !== held.pointer) return
      if (!held.dragging && Math.hypot(event.clientX - held.start.x, event.clientY - held.start.y) < DRAG_SLOP_PX) return
      if (!held.dragging) held.holder.setPointerCapture(held.pointer)
      held.dragging = true
      event.preventDefault()
      const at = { x: event.clientX, y: event.clientY }
      setGhost({ label: held.dragged.label, kind: held.dragged.tab.kind, at })
      const next = dropTargetAt(at, root.current === null ? [] : measurePanes(root.current), { key: held.dragged.key, from: held.dragged.from })
      if (sameDropTarget(targetRef.current, next)) return
      targetRef.current = next
      setTarget(next)
    }
    const finish = (event: PointerEvent) => {
      const held = candidate.current
      if (held === null || event.pointerId !== held.pointer) return
      const landed = targetRef.current
      clear()
      if (!held.dragging) return
      dropped.current = true
      const outside = droppedOutside({ x: event.clientX, y: event.clientY }, { width: window.innerWidth, height: window.innerHeight })
      dropRef.current({ dragged: held.dragged, target: outside ? null : landed, outside })
    }
    const cancel = (event: PointerEvent) => {
      if (candidate.current?.pointer === event.pointerId) clear()
    }
    const pressed = () => {
      dropped.current = false
    }
    const escape = (event: KeyboardEvent) => {
      dropped.current = false
      if (event.key !== "Escape" || candidate.current?.dragging !== true) return
      event.preventDefault()
      clear()
    }
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", cancel)
    window.addEventListener("lostpointercapture", cancel)
    window.addEventListener("blur", clear)
    window.addEventListener("keydown", escape)
    window.addEventListener("pointerdown", pressed, true)
    return () => {
      window.removeEventListener("pointerdown", pressed, true)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", cancel)
      window.removeEventListener("lostpointercapture", cancel)
      window.removeEventListener("blur", clear)
      window.removeEventListener("keydown", escape)
    }
  }, [root])

  return {
    begin: (event, dragged, holder) => {
      if (event.button !== 0 || event.pointerType !== "mouse" || candidate.current !== null) return
      candidate.current = { pointer: event.pointerId, dragged, start: { x: event.clientX, y: event.clientY }, holder, dragging: false }
    },
    ghost,
    target,
    swallowsClick: () => {
      const was = dropped.current
      dropped.current = false
      return was
    },
  }
}
