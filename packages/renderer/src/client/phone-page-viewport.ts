/** Keep layout width stable while the visual viewport leaves room for the keyboard.
 * Board gestures stay on their own SVG; the surrounding page never magnifies. */
export const installPhonePageViewport = (
  root: HTMLElement,
  page: Document = document,
  viewport: VisualViewport | undefined = window.visualViewport ?? undefined,
): (() => void) => {
  const view = page.defaultView
  let frame: number | undefined
  const revealInput = (): void => {
    frame = undefined
    const input = page.activeElement
    if (input === null || !root.contains(input) || !input.matches("input, textarea, [contenteditable=true]")) return
    const bounds = input.getBoundingClientRect()
    const visible = root.getBoundingClientRect()
    // A very short landscape viewport cannot fit both chrome and an editor.
    // Scroll only this page container; never pan the browser or transcript.
    if (bounds.bottom > visible.bottom) root.scrollTop += Math.ceil(bounds.bottom - visible.bottom)
    else if (bounds.top < visible.top) root.scrollTop -= Math.ceil(visible.top - bounds.top)
  }
  const scheduleReveal = (): void => {
    if (frame !== undefined) view?.cancelAnimationFrame(frame)
    frame = view?.requestAnimationFrame(revealInput)
  }
  const holdScale = (event: Event): void => event.preventDefault()
  const holdViewport = (): void => {
    root.style.setProperty("--phone-layout-width", `${page.documentElement.clientWidth}px`)
    if (viewport !== undefined) {
      root.style.setProperty("--phone-layout-height", `${viewport.height}px`)
      root.style.setProperty("--phone-layout-top", `${viewport.offsetTop}px`)
      // Below this, preserve enough layout for the chrome and editor and let
      // the root scroll, instead of collapsing the conversation to zero height.
      root.style.setProperty("--phone-layout-min-height", "240px")
    }
    scheduleReveal()
  }
  const gestureOptions: AddEventListenerOptions = { passive: false }

  page.addEventListener("gesturestart", holdScale, gestureOptions)
  page.addEventListener("gesturechange", holdScale, gestureOptions)
  page.addEventListener("gestureend", holdScale, gestureOptions)
  page.addEventListener("focusin", scheduleReveal)
  viewport?.addEventListener("resize", holdViewport)
  viewport?.addEventListener("scroll", holdViewport)
  page.defaultView?.addEventListener("resize", holdViewport)
  holdViewport()

  return () => {
    page.removeEventListener("gesturestart", holdScale, gestureOptions)
    page.removeEventListener("gesturechange", holdScale, gestureOptions)
    page.removeEventListener("gestureend", holdScale, gestureOptions)
    page.removeEventListener("focusin", scheduleReveal)
    if (frame !== undefined) view?.cancelAnimationFrame(frame)
    viewport?.removeEventListener("resize", holdViewport)
    viewport?.removeEventListener("scroll", holdViewport)
    page.defaultView?.removeEventListener("resize", holdViewport)
    root.style.removeProperty("--phone-layout-width")
    root.style.removeProperty("--phone-layout-height")
    root.style.removeProperty("--phone-layout-top")
    root.style.removeProperty("--phone-layout-min-height")
  }
}
