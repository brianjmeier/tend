/**
 * A tab under the hand, carried: past a few px of travel the tab lifts as
 * a ghost that follows the pointer; let go past the window's edge it is
 * carried out — the caller decides into what. Inside the window a lifted
 * tab simply lands again (boards keep no order), and the press that would
 * have followed the release is swallowed so a drag never doubles as a
 * click. One machine for every strip that carries tabs out — a board's
 * tabs above the sheet, a window's tabs of boards.
 *
 * The ghost is mounted once as a drag begins and moved by hand from then
 * on — a pointer's rate is no rate to render a strip at.
 */

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

import { droppedOutsideViewport, TAB_DRAG_SLOP_PX } from "../own-window"

export type TabGhost<K> = {
  readonly key: K
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type TabHandlers = {
  readonly onClick: () => void
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
  readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void
  readonly onPointerCancel: () => void
}

export function useTabCarry<K>({
  onCarryOut,
  same = (a, b) => a === b,
  viewport = () => ({ width: window.innerWidth, height: window.innerHeight }),
}: {
  /** A tab let go past the viewport, with the screen point it was let go
   *  at. Absent, tabs are only ever pressed. */
  readonly onCarryOut: ((key: K, screen: { readonly x: number; readonly y: number }) => void) | undefined
  /** Two keys name one tab (a structural key). */
  readonly same?: (a: K, b: K) => boolean
  /** The window's own viewport, for the outside test. */
  readonly viewport?: () => { readonly width: number; readonly height: number }
}): {
  /** The handlers a tab wears; `onPress` is what a plain press does. */
  readonly handlersFor: (key: K, onPress: () => void) => TabHandlers
  /** The ghost while a tab is carried, else null. */
  readonly ghost: TabGhost<K> | null
  /** The ghost's element: the machine moves it by hand. */
  readonly ghostRef: (element: HTMLElement | null) => void
} {
  const drag = useRef<{
    key: K
    pointerId: number
    startX: number
    startY: number
    grabX: number
    grabY: number
    width: number
    height: number
    dragging: boolean
  } | null>(null)
  const [ghost, setGhost] = useState<TabGhost<K> | null>(null)
  const ghostElement = useRef<HTMLElement | null>(null)
  const swallowPress = useRef(false)
  const handlersFor = (key: K, onPress: () => void): TabHandlers => ({
    onClick: () => {
      if (swallowPress.current) {
        swallowPress.current = false
        return
      }
      onPress()
    },
    onPointerDown: (event) => {
      if (onCarryOut === undefined || event.button !== 0) return
      const rect = event.currentTarget.getBoundingClientRect()
      drag.current = {
        key,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        grabX: event.clientX - rect.left,
        grabY: event.clientY - rect.top,
        width: rect.width,
        height: rect.height,
        dragging: false,
      }
    },
    onPointerMove: (event) => {
      const current = drag.current
      if (current === null || !same(current.key, key) || event.pointerId !== current.pointerId) return
      const x = event.clientX - current.grabX
      const y = event.clientY - current.grabY
      if (!current.dragging) {
        if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < TAB_DRAG_SLOP_PX) {
          return
        }
        current.dragging = true
        event.currentTarget.setPointerCapture?.(event.pointerId)
        setGhost({ key, x, y, width: current.width, height: current.height })
        return
      }
      const element = ghostElement.current
      if (element !== null) {
        element.style.left = `${x}px`
        element.style.top = `${y}px`
      }
    },
    onPointerUp: (event) => {
      const current = drag.current
      if (current === null || !same(current.key, key) || event.pointerId !== current.pointerId) return
      drag.current = null
      if (!current.dragging) return
      setGhost(null)
      swallowPress.current = true
      if (droppedOutsideViewport({ x: event.clientX, y: event.clientY }, viewport())) {
        onPress()
        onCarryOut?.(key, { x: event.screenX, y: event.screenY })
      }
    },
    onPointerCancel: () => {
      drag.current = null
      setGhost(null)
    },
  })
  return {
    handlersFor,
    ghost,
    ghostRef: (element) => {
      ghostElement.current = element
    },
  }
}
