/**
 * A menu or popover closes on a press outside it or on Esc (h3: Esc
 * follows focus — with a menu open it closes that first). The element is
 * whatever the caller renders; a press inside it is the caller's.
 */

import { useEffect } from "react"

export const useDismiss = (
  open: boolean,
  inside: (target: EventTarget | null) => boolean,
  onDismiss: () => void,
): void => {
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      /* A sheet's scrim (the phone's menus) is outside whatever it wraps. */
      const scrim = event.target instanceof HTMLElement && event.target.closest("[data-scrim]") !== null
      const ownTrigger = event.target instanceof Element && event.target.closest("[data-menu-trigger]") !== null
      if (scrim || (!ownTrigger && !inside(event.target))) onDismiss()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      onDismiss()
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    document.addEventListener("keydown", onKeyDown, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true)
      document.removeEventListener("keydown", onKeyDown, true)
    }
  }, [open, inside, onDismiss])
}
