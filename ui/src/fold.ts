/**
 * The one measured number a fold needs.
 *
 * Anything that closes on this canvas — a stack of cards under its plate, a
 * region into its title bar — glides between nothing and its own height in
 * pixels, never `fr` tricks: interpolating a track collapses on a curve the
 * choreography cannot share. So the body's real height is read from layout
 * and written onto the slot as a custom property, and the slot's own
 * transition does the rest.
 *
 * The measurement is taken once before the first paint and kept honest after
 * that by a `ResizeObserver` — a card growing, a nested stack dealing open, a
 * drawer opening all resize the body without the component rendering. Still
 * no clock anywhere: the observer speaks only when layout does.
 *
 * `CardStack` in `tend-ui.tsx` folds on this same grammar and spells it
 * again rather than calling this: the kit is copied whole into a context
 * that owns it (§9), so it may only reach for public `tend/ui` exports, and
 * a measuring hook is not one. The stylesheet is where the two are really
 * held together — one `--fold-duration`, one slot grammar.
 */

import { useEffect, useLayoutEffect, type RefObject } from "react"

/**
 * Keeps `variable` on the body's parent — the slot — equal to the body's
 * drawn height.
 */
export const useMeasuredHeight = (
  body: RefObject<HTMLElement | null>,
  variable: string,
): void => {
  /* Before the first paint, so a fold that opens already knows how far. */
  useLayoutEffect(() => {
    const element = body.current
    element?.parentElement?.style.setProperty(
      variable,
      `${element.offsetHeight}px`,
    )
  }, [body, variable])
  /* And live from then on. The callback holds the slot and the element it
     measures, nothing else — a closure over the render that installed it
     would pin that render's whole scope for the observer's lifetime. */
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
