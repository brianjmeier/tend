
import { useEffect, useLayoutEffect, type RefObject } from "react"

export const useMeasuredHeight = (
  body: RefObject<HTMLElement | null>,
  variable: string,
): void => {
  useLayoutEffect(() => {
    const element = body.current
    element?.parentElement?.style.setProperty(
      variable,
      `${element.offsetHeight}px`,
    )
  }, [body, variable])
  useEffect(() => {
    const element = body.current
    if (element === null || typeof ResizeObserver === "undefined") return
    const slot = element.parentElement
    if (slot === null) return
    const follow = new ResizeObserver(() => {
      slot.style.setProperty(variable, `${element.offsetHeight}px`)
    })
    follow.observe(element)
    return () => follow.disconnect()
  }, [body, variable])
}
