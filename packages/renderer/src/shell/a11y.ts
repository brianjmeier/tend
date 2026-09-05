import { useEffect, useRef } from "react"

const focusableSelector =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'

/**
 * Returns focus to whatever was focused before `active` became true. Pair it
 * with an explicit focus-into when the surface opens.
 */
export const useRestoreFocus = (active: boolean) => {
  const previous = useRef<Element | null>(null)
  useEffect(() => {
    if (!active) return
    previous.current = document.activeElement
    return () => {
      if (
        previous.current instanceof HTMLElement &&
        previous.current.isConnected
      ) {
        previous.current.focus()
      }
      previous.current = null
    }
  }, [active])
}

/** Keeps Tab cycling inside a modal container; call from its onKeyDown. */
export const trapTabKey = (
  event: React.KeyboardEvent<HTMLElement>,
  container: HTMLElement,
) => {
  if (event.key !== "Tab") return
  const items = Array.from(
    container.querySelectorAll<HTMLElement>(focusableSelector),
  ).filter((item) => item.offsetParent !== null)
  if (items.length === 0) return
  const first = items[0]!
  const last = items[items.length - 1]!
  if (!container.contains(document.activeElement)) {
    event.preventDefault()
    first.focus()
    return
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
    return
  }
  if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

/** One question, asked one way: does this person want motion kept still? */
export const reducedMotionIsRequested = (): boolean =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
