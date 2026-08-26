import { useLayoutEffect, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

/**
 * A menu that hangs below its anchor from the body, not from the anchor's
 * own subtree. The tab strip scrolls (`overflow-x: auto`) and the tile clips
 * (`overflow: hidden`), and per CSS an auto on one axis makes the other
 * axis clip too — so a menu positioned inside the strip is cut off at the
 * strip's bottom edge no matter its z-index. Living on the body, like the
 * carried tab's ghost, it escapes every clip between it and the viewport.
 *
 * The anchor is measured when the menu opens and again on resize or any
 * scroll (captured, so the strip's own scrolling counts); the menu never
 * moves on its own. The left edge is clamped so the menu's minimum width
 * stays inside the window.
 */
export function FloatingMenu({
  anchor,
  className,
  label,
  minWidth = 224,
  placement = "below",
  children,
}: {
  readonly anchor: HTMLElement
  readonly className: string
  readonly label: string
  /** The menu's own `min-width`, in px — the clamp needs to know it. */
  readonly minWidth?: number
  /** Which side of the anchor the menu hangs from: below (a strip's
   *  picker) or above (a control at the window's foot). */
  readonly placement?: "below" | "above"
  readonly children: ReactNode
}) {
  const [place, setPlace] = useState<{
    top?: number
    bottom?: number
    left: number
  } | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const rect = anchor.getBoundingClientRect()
      const margin = 4
      const left = Math.max(
        margin,
        Math.min(rect.left, window.innerWidth - margin - minWidth),
      )
      setPlace(
        placement === "above"
          ? { bottom: window.innerHeight - rect.top + 2, left }
          : { top: rect.bottom - 2, left },
      )
    }
    measure()
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    return () => {
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    }
  }, [anchor, minWidth, placement])
  if (place === null) return null
  return createPortal(
    <div
      className={className}
      role="menu"
      aria-label={label}
      style={{
        ...(place.top !== undefined ? { top: `${place.top}px` } : {}),
        ...(place.bottom !== undefined ? { bottom: `${place.bottom}px` } : {}),
        left: `${place.left}px`,
      }}
    >
      {children}
    </div>,
    document.body,
  )
}
